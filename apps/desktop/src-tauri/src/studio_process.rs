use std::{
    env,
    io::{self, Read, Write},
    mem::size_of,
    os::windows::{
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
        process::CommandExt,
    },
    process::{self, Command, Stdio},
    ptr::{null, null_mut},
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::System::{
    JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOBOBJECT_BASIC_ACCOUNTING_INFORMATION, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JobObjectBasicAccountingInformation, JobObjectExtendedLimitInformation,
        QueryInformationJobObject, SetInformationJobObject, TerminateJobObject,
    },
    Threading::{CREATE_NO_WINDOW, OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE},
};

pub struct StudioJob(OwnedHandle);
const MAX_CREDENTIAL_BYTES: usize = 64 * 1024;

pub fn start_frame(credentials: Vec<u8>) -> io::Result<Vec<u8>> {
    if credentials.len() > MAX_CREDENTIAL_BYTES {
        return Err(io::Error::other(
            "Слишком большой объём параметров подключения озвучки.",
        ));
    }
    let mut frame = Vec::with_capacity(5 + credentials.len());
    frame.push(1);
    frame.extend_from_slice(&(credentials.len() as u32).to_le_bytes());
    frame.extend(credentials);
    Ok(frame)
}

impl StudioJob {
    pub fn attach(pid: u32) -> io::Result<Self> {
        let job = owned(unsafe { CreateJobObjectW(null(), null()) })?;
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if unsafe {
            SetInformationJobObject(
                job.as_raw_handle(),
                JobObjectExtendedLimitInformation,
                (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )
        } == 0
        {
            return Err(io::Error::last_os_error());
        }
        let child = owned(unsafe { OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, pid) })?;
        if unsafe { AssignProcessToJobObject(job.as_raw_handle(), child.as_raw_handle()) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(Self(job))
    }

    pub fn stop(&self) -> io::Result<()> {
        let job = self.0.as_raw_handle();
        if unsafe { TerminateJobObject(job, 0) } == 0 {
            return Err(io::Error::last_os_error());
        }
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            let mut state = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
            if unsafe {
                QueryInformationJobObject(
                    job,
                    JobObjectBasicAccountingInformation,
                    (&mut state as *mut JOBOBJECT_BASIC_ACCOUNTING_INFORMATION).cast(),
                    size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>() as u32,
                    null_mut(),
                )
            } == 0
            {
                return Err(io::Error::last_os_error());
            }
            if state.ActiveProcesses == 0 {
                return Ok(());
            }
            if Instant::now() >= deadline {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "Studio processes did not exit",
                ));
            }
            thread::sleep(Duration::from_millis(25));
        }
    }
}

fn owned(handle: std::os::windows::io::RawHandle) -> io::Result<OwnedHandle> {
    if handle.is_null() {
        return Err(io::Error::last_os_error());
    }
    Ok(unsafe { OwnedHandle::from_raw_handle(handle) })
}

pub fn handle_worker() {
    let mut args = env::args_os().skip(1);
    if args.next().is_none_or(|value| value != "--studio-worker") {
        return;
    }
    // The parent attaches this process to its Job before it lets us create any children.
    let result = (|| {
        let mut input = io::stdin().lock();
        let mut header = [0; 5];
        input.read_exact(&mut header)?;
        let length = u32::from_le_bytes(header[1..].try_into().unwrap()) as usize;
        if header[0] != 1 || length > MAX_CREDENTIAL_BYTES {
            return Err(io::Error::other(
                "Не удалось получить параметры подключения озвучки.",
            ));
        }
        let mut credentials = vec![0; length];
        input.read_exact(&mut credentials)?;
        drop(input);

        let runtime = env::current_dir()?;
        let mut command = Command::new(runtime.join("bun.exe"));
        crate::child_env::without_narration_keys(&mut command);
        let mut child = command
            .arg("--no-env-file")
            .args(args)
            .arg("--narration-env-stdin")
            .stdin(Stdio::piped())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()?;
        {
            let mut pipe = child.stdin.take().expect("piped launcher stdin");
            pipe.write_all(&credentials)?;
        }
        child.wait()
    })();
    match result {
        Ok(status) => process::exit(status.code().unwrap_or(1)),
        Err(error) => {
            eprintln!("Не удалось запустить Bun: {error}");
            process::exit(1);
        }
    }
}
