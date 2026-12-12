use semver::Version;
use std::{
    env, fs,
    io::{self, BufRead, BufReader, Write},
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{self, ChildStdin, Command, Stdio},
    sync::Mutex,
};
use tauri::{AppHandle, Manager};
use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;

struct Prepared {
    version: String,
    input: ChildStdin,
}

struct Download {
    directory: PathBuf,
    total: u64,
}

#[derive(Default)]
pub struct PendingUpdate {
    prepared: Mutex<Option<Prepared>>,
    download: Mutex<Option<Download>>,
}

#[tauri::command]
pub fn update_progress(state: tauri::State<'_, PendingUpdate>) -> Option<(u64, u64)> {
    let download = state.download.lock().ok()?;
    let active = download.as_ref()?;
    // Read through handles: Windows can cache directory entries until curl closes the file.
    let received = ["Bestgen-update.exe", "runtime.tar.gz"]
        .iter()
        .filter_map(|name| {
            fs::File::open(active.directory.join(name))
                .ok()?
                .metadata()
                .ok()
        })
        .map(|file| file.len())
        .sum::<u64>();
    Some((received.min(active.total), active.total))
}

fn newer_release(current: &Version, version: &str) -> bool {
    let Ok(next) = Version::parse(version) else {
        return false;
    };
    next.cmp_precedence(current).is_gt()
        && (next.pre.is_empty() || next.pre.split('.').next() == current.pre.split('.').next())
}

fn download(version: &str, state: &PendingUpdate) -> io::Result<ChildStdin> {
    let executable = env::current_exe()?;
    let directory = executable
        .parent()
        .ok_or_else(|| io::Error::other("Missing install path"))?;
    if !directory.join("uninstall.exe").is_file()
        || !directory.join("runtime/.bestgen-runtime").is_file()
    {
        return Err(io::Error::other("Missing installed Bestgen"));
    }

    let work = tempfile::Builder::new()
        .prefix("bestgen-update-")
        .tempdir()?;
    let script = work.path().join("update.ps1");
    // Windows PowerShell 5 needs a BOM to read the localized error dialog.
    fs::write(&script, concat!("\u{feff}", include_str!("../update.ps1")))?;
    fs::write(
        work.path().join("download-runtime.ps1"),
        include_bytes!("../download-runtime.ps1"),
    )?;
    fs::write(
        work.path().join("update-arguments.ps1"),
        include_bytes!("../update-arguments.ps1"),
    )?;
    let windows =
        env::var_os("SystemRoot").ok_or_else(|| io::Error::other("Missing SystemRoot"))?;
    let powershell = Path::new(&windows).join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let mut command = Command::new(powershell);
    crate::child_env::without_narration_keys(&mut command);
    let mut helper = command
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
        ])
        .arg(script)
        .args(["-Version", version, "-ParentId", &process::id().to_string()])
        .arg("-Executable")
        .arg(executable)
        .current_dir(env::temp_dir())
        .env_remove("BESTGEN_INSTALLER_TEST_URL")
        .env_remove("BESTGEN_UPDATE_RUNTIME")
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    for line in BufReader::new(helper.stdout.take().unwrap()).lines() {
        let line = line?;
        if line == "READY" {
            // The helper now owns cleanup. EOF without an install request cancels the update.
            let _ = work.keep();
            return Ok(helper.stdin.take().unwrap());
        }
        if let Some(total) = line.strip_prefix("BYTES ").and_then(|n| n.parse().ok()) {
            *state.download.lock().unwrap() = Some(Download {
                directory: work.path().to_owned(),
                total,
            });
        }
    }
    let _ = helper.wait();
    Err(io::Error::other("Could not verify the update"))
}

#[tauri::command]
pub async fn prepare_update(app: AppHandle, version: String) -> Result<(), String> {
    if !newer_release(&app.package_info().version, &version) {
        return Err("invalid-version".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<PendingUpdate>();
        let mut pending = state.prepared.try_lock().map_err(|_| "busy")?;
        let install = app.path().resource_dir().map_err(|_| "install-path")?;
        let runtime = fs::canonicalize(install.join("runtime")).map_err(|_| "install-path")?;
        crate::installer_runtime::ensure_no_user_data(&runtime).map_err(|error| {
            eprintln!("Bestgen update: {error}");
            if error.kind() == io::ErrorKind::DirectoryNotEmpty {
                format!("user-data:{error}")
            } else {
                "install-path".to_owned()
            }
        })?;
        if pending
            .as_ref()
            .is_some_and(|update| update.version == version)
        {
            return Ok(());
        }
        let result = download(&version, &state);
        state.download.lock().unwrap().take();
        let input = result.map_err(|error| {
            eprintln!("Bestgen update: {error}");
            "download"
        })?;
        *pending = Some(Prepared { version, input });
        Ok(())
    })
    .await
    .map_err(|_| "prepare")?
}

#[tauri::command]
pub fn install_update(app: AppHandle, version: String) -> Result<(), ()> {
    let state = app.state::<PendingUpdate>();
    let mut pending = state.prepared.try_lock().map_err(|_| ())?;
    if pending
        .as_ref()
        .is_none_or(|update| update.version != version)
    {
        return Err(());
    }
    pending
        .take()
        .unwrap()
        .input
        .write_all(b"INSTALL\n")
        .map_err(|_| ())?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_newer_release_on_the_installed_channel_can_be_prepared() {
        let current = Version::parse("0.1.0-preview.9").unwrap();
        assert!(newer_release(&current, "0.1.0-preview.10"));
        assert!(newer_release(&current, "0.1.0"));
        for invalid in [
            "0.1.0-preview.8",
            "0.1.0-preview.9+build",
            "0.2.0-beta.1",
            "../setup",
        ] {
            assert!(!newer_release(&current, invalid));
        }
        assert!(!newer_release(&Version::new(0, 1, 0), "0.2.0-preview.1"));
    }
}
