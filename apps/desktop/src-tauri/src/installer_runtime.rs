use std::{
    env, fs,
    io::{self, ErrorKind},
    os::windows::{
        fs::MetadataExt,
        io::{FromRawHandle, OwnedHandle},
        process::CommandExt,
    },
    path::Path,
    process::{self, Command},
};
use windows_sys::Win32::{
    Foundation::{ERROR_ALREADY_EXISTS, GetLastError},
    System::Threading::CreateMutexW,
};

const DIRECTORY: u32 = 0x10;
const REPARSE_POINT: u32 = 0x400;
const MARKER: &str = ".bestgen-runtime";
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub fn handle_command() {
    let mut args = env::args_os().skip(1);
    let command = args.next();
    let result = match command.as_deref().and_then(|value| value.to_str()) {
        Some("--install-runtime") => match (args.next(), args.next()) {
            (Some(directory), None) => install_runtime(Path::new(&directory)),
            _ => Err(io::Error::new(ErrorKind::InvalidInput, "Expected installation directory")),
        },
        Some("--recover-runtime" | "--uninstall-runtime") => match (args.next(), args.next()) {
            (Some(directory), None) => fs::canonicalize(directory).and_then(|directory| {
                if command.as_deref().is_some_and(|value| value == "--recover-runtime") {
                    recover_runtime(&directory)
                } else {
                    remove_owned_runtime(&directory.join("runtime.installing"))?;
                    remove_owned_runtime(&directory.join("runtime"))
                }
            }),
            _ => Err(io::Error::new(ErrorKind::InvalidInput, "Expected installation directory")),
        },
        Some("--remove-installer-runtime") => match (args.next(), args.next()) {
            (Some(name), None) if name == "runtime" || name == "runtime.installing" => {
                env::current_exe().and_then(|executable| {
                    let directory = executable.parent().ok_or_else(|| {
                        io::Error::new(ErrorKind::InvalidInput, "Missing installation directory")
                    })?;
                    remove_owned_runtime(&fs::canonicalize(directory)?.join(name))
                })
            }
            _ => Err(io::Error::new(ErrorKind::InvalidInput, "Unknown runtime directory")),
        }
        _ => return,
    };
    if let Err(error) = result {
        eprintln!("Bestgen installer runtime: {error}");
        process::exit(1);
    }
    process::exit(0);
}

pub fn recover_if_needed() -> io::Result<()> {
    let executable = env::current_exe()?;
    let directory = fs::canonicalize(executable.parent().ok_or_else(|| {
        io::Error::new(ErrorKind::InvalidInput, "Missing installation directory")
    })?)?;
    if !owned_runtime_exists(&directory.join("runtime.installing"))? {
        return Ok(());
    }
    let name: Vec<u16> = "Local\\dev.bestgen.desktop.installer".encode_utf16().chain([0]).collect();
    let handle = unsafe { CreateMutexW(std::ptr::null(), 0, name.as_ptr()) };
    if handle.is_null() {
        return Err(io::Error::last_os_error());
    }
    let busy = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
    let _guard = unsafe { OwnedHandle::from_raw_handle(handle) };
    if busy {
        return Err(io::Error::new(ErrorKind::WouldBlock, "Bestgen is being installed or removed"));
    }
    recover_runtime(&directory)
}

fn recover_runtime(directory: &Path) -> io::Result<()> {
    let stage = directory.join("runtime.installing");
    if !owned_runtime_exists(&stage)? {
        return Ok(());
    }
    let runtime = directory.join("runtime");
    let previous = stage.join("previous");
    let prepared = stage.join("next");
    let prepared_executable = stage.join("bestgen.exe");
    // Both directory moves precede the atomic EXE swap. If the staged EXE still
    // exists, the swap never happened and the old runtime still belongs to it.
    let swap_pending = match fs::symlink_metadata(&prepared_executable) {
        Ok(metadata) if metadata.is_file() && metadata.file_attributes() & REPARSE_POINT == 0 => true,
        Ok(_) => return Err(io::Error::new(ErrorKind::InvalidData, "Invalid staged executable")),
        Err(error) if error.kind() == ErrorKind::NotFound => false,
        Err(error) => return Err(error),
    };
    if swap_pending {
        if !owned_runtime_exists(&prepared)? && owned_runtime_exists(&runtime)? {
            fs::rename(&runtime, &prepared)?;
        }
        if owned_runtime_exists(&previous)? {
            fs::rename(&previous, &runtime)?;
        }
        // A later cleanup failure must leave the restored runtime in place on retry.
        fs::remove_file(&prepared_executable)?;
    }
    remove_owned_runtime(&stage)
}

fn install_runtime(directory: &Path) -> io::Result<()> {
    let directory = fs::canonicalize(directory)?;
    let executable = env::current_exe()?;
    let runtime = directory.join("runtime");
    let stage = directory.join("runtime.installing");
    let previous = stage.join("previous");
    recover_runtime(&directory)?;
    let had_runtime = owned_runtime_exists(&runtime)?;
    fs::create_dir(&stage)?;
    if let Err(error) = fs::File::create_new(stage.join(MARKER)) {
        let _ = fs::remove_dir(&stage);
        return Err(error);
    }
    let prepared = stage.join("next");
    let prepared_executable = stage.join("bestgen.exe");
    let result = (|| {
        fs::create_dir(&prepared)?;
        let windows = env::var_os("SystemRoot").ok_or_else(|| {
            io::Error::new(ErrorKind::NotFound, "Missing Windows system directory")
        })?;
        let tar = Path::new(&windows).join("System32/tar.exe");
        let archive = executable.with_file_name("bestgen-runtime.tar.gz");
        let output = Command::new(tar)
            .arg("-xf")
            .arg(archive)
            .arg("-C")
            .arg(&prepared)
            .creation_flags(CREATE_NO_WINDOW)
            .output()?;
        if !output.status.success() {
            return Err(io::Error::other(format!(
                "Could not extract Bestgen Studio: {}",
                String::from_utf8_lossy(&output.stderr)
            )));
        }
        for file in [
            "bun.exe",
            "scripts/start.ts",
            "apps/studio/.next/BUILD_ID",
            "apps/server/dist/index.js",
            "chrome/chrome-headless-shell.exe",
            "ffmpeg/bin/ffmpeg.exe",
            "ffmpeg/bin/ffprobe.exe",
        ] {
            if !fs::metadata(prepared.join(file))?.is_file() {
                return Err(io::Error::other(format!("Missing runtime file: {file}")));
            }
        }
        fs::File::create_new(prepared.join(MARKER))?;
        fs::copy(&executable, &prepared_executable)?;
        if had_runtime {
            fs::rename(&runtime, &previous)?;
        }
        if let Err(error) = fs::rename(&prepared, &runtime) {
            if had_runtime {
                fs::rename(&previous, &runtime)?;
            }
            return Err(error);
        }
        if let Err(error) = fs::rename(&prepared_executable, directory.join("bestgen.exe")) {
            fs::rename(&runtime, &prepared)?;
            if had_runtime {
                fs::rename(&previous, &runtime)?;
            }
            return Err(error);
        }
        Ok(())
    })();
    // Keep a backup for recovery if restoring the prior runtime failed.
    if result.is_ok() || matches!(owned_runtime_exists(&previous), Ok(false)) {
        if let Err(error) = remove_owned_runtime(&stage) {
            eprintln!("Bestgen installer staging cleanup: {error}");
        }
    }
    result
}

fn owned_runtime_exists(runtime: &Path) -> io::Result<bool> {
    let metadata = match fs::symlink_metadata(runtime) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(error),
    };
    if !metadata.is_dir() || metadata.file_attributes() & REPARSE_POINT != 0 {
        return Err(io::Error::new(ErrorKind::InvalidData, "Invalid runtime directory"));
    }
    let marker = runtime.join(MARKER);
    let metadata = fs::symlink_metadata(&marker)?;
    if !metadata.is_file() || metadata.file_attributes() & REPARSE_POINT != 0 {
        return Err(io::Error::new(ErrorKind::InvalidData, "Invalid runtime ownership marker"));
    }
    Ok(true)
}

fn remove_owned_runtime(runtime: &Path) -> io::Result<()> {
    if !owned_runtime_exists(runtime)? {
        return Ok(());
    }
    let marker = runtime.join(MARKER);
    // Keep ownership during cleanup so locked files can be retried.
    for entry in fs::read_dir(runtime)? {
        let entry = entry?;
        if entry.file_name() == MARKER {
            continue;
        }
        if entry.metadata()?.file_attributes() & DIRECTORY != 0 {
            fs::remove_dir_all(entry.path())?;
        } else {
            fs::remove_file(entry.path())?;
        }
    }
    fs::remove_file(&marker)?;
    if let Err(error) = fs::remove_dir(runtime) {
        if fs::symlink_metadata(runtime).is_ok_and(|metadata| {
            metadata.is_dir() && metadata.file_attributes() & REPARSE_POINT == 0
        }) {
            let _ = fs::File::create_new(marker);
        }
        return Err(error);
    }
    Ok(())
}
