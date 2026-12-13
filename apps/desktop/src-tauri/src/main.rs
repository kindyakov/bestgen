#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(windows)]
mod child_env;
#[cfg(windows)]
mod installer_runtime;
#[cfg(windows)]
mod studio_process;
#[cfg(windows)]
mod update;

use std::{
    fs::{OpenOptions, create_dir_all},
    io::Write,
    sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicBool, Ordering},
    },
};

use tauri::{
    App, AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder,
    webview::{NewWindowResponse, PageLoadEvent},
};
use tauri_plugin_shell::{
    ShellExt,
    process::{CommandChild, CommandEvent},
};

const READY: &str = "BESTGEN_STUDIO_READY ";

struct StudioProcess {
    child: Mutex<Option<CommandChild>>,
    stopping: Arc<AtomicBool>,
    #[cfg(windows)]
    job: studio_process::StudioJob,
}

fn error_dialog(message: &str) {
    rfd::MessageDialog::new()
        .set_title("Bestgen")
        .set_level(rfd::MessageLevel::Error)
        .set_description(message)
        .show();
}

fn exit_with_error(app: &AppHandle, smoke: bool, message: &str) {
    eprintln!("{message}");
    if !smoke {
        error_dialog(message);
    }
    app.exit(1);
}

fn studio_url(line: &str) -> Option<Url> {
    let url = Url::parse(line.trim().strip_prefix(READY)?).ok()?;
    (url.scheme() == "http"
        && url.host_str() == Some("127.0.0.1")
        && url.port().is_some()
        && url.path() == "/"
        && url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none())
    .then_some(url)
}

fn start_studio(
    app: &mut App,
    smoke: bool,
    #[cfg(windows)] narration_credentials: Vec<u8>,
) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(windows)]
    installer_runtime::recover_if_needed()?;
    let runtime = app.path().resource_dir()?.join("runtime");
    let logs = app.path().app_log_dir()?;
    create_dir_all(&logs)?;
    let log_path = logs.join("studio.log");
    let mut log = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)?;
    let mut args = vec!["scripts/start.ts", "--desktop"];
    if smoke {
        args.push("--smoke");
    }
    #[cfg(windows)]
    let executable = {
        args.insert(0, "--studio-worker");
        std::env::current_exe()?
    };
    #[cfg(not(windows))]
    let executable = runtime.join("bun.exe");
    let version = app.package_info().version.to_string();
    let (mut events, child) = app
        .shell()
        .command(executable)
        .args(args)
        .current_dir(&runtime)
        .env("BESTGEN_FFMPEG_DIR", runtime.join("ffmpeg/bin"))
        .env(
            "HYPERFRAMES_BROWSER_PATH",
            runtime.join("chrome/chrome-headless-shell.exe"),
        )
        .env("BESTGEN_INSTALLED_VERSION", &version)
        .env("BESTGEN_RUNTIME_DIR", &runtime)
        .env("NEXT_TELEMETRY_DISABLED", "1")
        .set_process_group(!cfg!(windows))
        .kill_on_drop(true)
        .spawn()?;
    #[cfg(windows)]
    let (job, child) = {
        let mut child = child;
        let job = studio_process::StudioJob::attach(child.pid())?;
        child.write(&studio_process::start_frame(narration_credentials)?)?;
        (job, child)
    };
    let stopping = Arc::new(AtomicBool::new(false));
    app.manage(StudioProcess {
        child: Mutex::new(Some(child)),
        stopping: Arc::clone(&stopping),
        #[cfg(windows)]
        job,
    });

    let origin = Arc::new(OnceLock::<Url>::new());
    let allowed_origin = Arc::clone(&origin);
    let popup_origin = Arc::clone(&origin);
    let loaded_origin = Arc::clone(&origin);
    let page_loaded = Arc::new(AtomicBool::new(false));
    let page_load_event = Arc::clone(&page_loaded);
    let browser = app.handle().clone();
    let popup_browser = browser.clone();
    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Bestgen")
        .inner_size(1350.0, 860.0)
        .min_inner_size(800.0, 550.0)
        .visible(!smoke)
        .disable_drag_drop_handler()
        .initialization_script(format!("window.__BESTGEN_DESKTOP_VERSION__ = {version:?};"))
        .on_navigation(move |url| {
            let startup = url.host_str() == Some("tauri.localhost")
                && matches!(url.path(), "/" | "/index.html");
            if startup
                || allowed_origin
                    .get()
                    .is_some_and(|studio| url.origin() == studio.origin())
            {
                return true;
            }
            if allowed_origin.get().is_some() {
                open_in_browser(&browser, url);
            }
            false
        })
        .on_new_window(move |url, _| {
            if popup_origin.get().is_some() {
                open_in_browser(&popup_browser, &url);
            }
            NewWindowResponse::Deny
        })
        .on_page_load(move |_, payload| {
            if payload.event() == PageLoadEvent::Finished
                && loaded_origin
                    .get()
                    .is_some_and(|studio| payload.url() == studio)
            {
                page_load_event.store(true, Ordering::Relaxed);
            }
        })
        .build()?;
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        while let Some(event) = events.recv().await {
            match event {
                CommandEvent::Stdout(line) => {
                    let _ = writeln!(log, "{}", String::from_utf8_lossy(&line));
                    if let Some(url) = studio_url(&String::from_utf8_lossy(&line))
                        && origin.set(url.clone()).is_ok()
                        && window.navigate(url).is_err()
                    {
                        break;
                    }
                }
                CommandEvent::Stderr(line) => {
                    let _ = writeln!(log, "{}", String::from_utf8_lossy(&line));
                }
                CommandEvent::Error(error) => {
                    let _ = writeln!(log, "{error}");
                    break;
                }
                CommandEvent::Terminated(status) => {
                    let _ = writeln!(log, "Studio exited: {:?}", status.code);
                    if smoke && status.code == Some(0) && page_loaded.load(Ordering::Relaxed) {
                        handle.exit(0);
                        return;
                    }
                    if smoke && status.code == Some(0) {
                        let _ = writeln!(log, "WebView2 did not finish loading Studio");
                    }
                    break;
                }
                _ => {}
            }
        }
        if !stopping.load(Ordering::Acquire) {
            exit_with_error(
                &handle,
                smoke,
                &format!(
                    "Работа Studio прервана. Журнал запуска: {}",
                    log_path.display()
                ),
            );
        }
    });
    Ok(())
}

fn is_browser_link(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.host_str().is_some()
        && url.username().is_empty()
        && url.password().is_none()
        && url.host_str() != Some("tauri.localhost")
}

fn open_in_browser(app: &AppHandle, url: &Url) {
    if !is_browser_link(url) {
        return;
    }

    #[allow(deprecated)]
    let result = app.shell().open(url.as_str(), None);
    if result.is_err() {
        error_dialog(if is_update_download(url) {
            "Не удалось открыть ссылку на установщик Bestgen."
        } else {
            "Не удалось открыть ссылку в браузере."
        });
    }
}

fn is_update_download(url: &Url) -> bool {
    if url.scheme() != "https"
        || url.host_str() != Some("github.com")
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return false;
    }
    let Some(segments) = url.path_segments() else {
        return false;
    };
    let segments: Vec<_> = segments.collect();
    matches!(
        segments.as_slice(),
        ["kindyakov", "bestgen", "releases", "download", version, "Bestgen-windows-x64-setup.exe"]
        if version.strip_prefix('v').is_some_and(|value| {
            !value.is_empty() && value.bytes().all(|byte| {
                byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'+')
            })
        })
    )
}

fn main() {
    #[cfg(windows)]
    {
        installer_runtime::handle_command();
        studio_process::handle_worker();
    }
    #[cfg(windows)]
    let narration_credentials = child_env::take_narration_credentials();

    let smoke = std::env::args_os().any(|arg| arg == "--smoke");
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder
        .manage(update::PendingUpdate::default())
        .invoke_handler(tauri::generate_handler![
            update::prepare_update,
            update::update_progress,
            update::install_update
        ]);
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(move |app, _, _| {
        if !smoke && let Some(window) = app.get_webview_window("main") {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }));
    let app = builder
        .plugin(tauri_plugin_shell::init())
        .setup(move |app| {
            start_studio(
                app,
                smoke,
                #[cfg(windows)]
                narration_credentials,
            )
        })
        .build(tauri::generate_context!());
    match app {
        Ok(app) => app.run(|handle, event| {
            if let RunEvent::Exit = event
                && let Some(process) = handle.try_state::<StudioProcess>()
            {
                process.stopping.store(true, Ordering::Release);
                #[cfg(windows)]
                if let Err(error) = process.job.stop() {
                    eprintln!("Не удалось дождаться завершения Studio: {error}");
                }
                drop(process.child.lock().unwrap().take());
            }
        }),
        Err(error) => {
            let message = format!("Не удалось запустить Bestgen. {error}");
            eprintln!("{message}");
            if !smoke {
                error_dialog(&message);
            }
            std::process::exit(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_only_the_official_setup_download() {
        let official = "https://github.com/kindyakov/bestgen/releases/download/v0.1.0-preview.6/Bestgen-windows-x64-setup.exe";
        assert!(is_update_download(&Url::parse(official).unwrap()));
        for invalid in [
            official.replace("https:", "http:"),
            official.replace("github.com", "github.com.example"),
            official.replace("/kindyakov/", "/another-owner/"),
            official.replace("Bestgen-windows-x64-setup.exe", "other.exe"),
            format!("{official}?redirect=elsewhere"),
        ] {
            assert!(
                !is_update_download(&Url::parse(&invalid).unwrap()),
                "{invalid}"
            );
        }
    }

    #[test]
    fn browser_handoff_accepts_web_links_only() {
        for address in [
            "https://example.com/a?b=c#section",
            "http://127.0.0.1:4318/assets/narration.mp3",
        ] {
            assert!(is_browser_link(&Url::parse(address).unwrap()), "{address}");
        }
        for address in [
            "file:///C:/Windows/notepad.exe",
            "ms-settings:display",
            "javascript:alert(1)",
            "about:blank",
            "https://user:password@example.com/",
            "http://tauri.localhost/index.html",
        ] {
            assert!(!is_browser_link(&Url::parse(address).unwrap()), "{address}");
        }
    }
}
