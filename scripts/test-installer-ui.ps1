#Requires -Version 7.4
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$tauri = (Resolve-Path "$PSScriptRoot/../apps/desktop/src-tauri").Path
$nsis = $env:BESTGEN_MAKENSIS ?? "$env:LOCALAPPDATA/tauri/NSIS-3.13/makensis.exe"
$target = $env:CARGO_TARGET_DIR ?? "$tauri/target"
$cache = "$env:LOCALAPPDATA/BestgenTestCache/update"
if (Test-Path "$cache/cargo/bin/cargo.exe") {
    $env:CARGO_HOME = "$cache/cargo"
    $env:RUSTUP_HOME = "$cache/rust"
    $env:Path = "$cache/cargo/bin;$env:Path"
}
cargo build --locked --manifest-path "$tauri/Cargo.toml" --target-dir $target
$work = [IO.Directory]::CreateTempSubdirectory('bestgen-ui-')
$diagnostics = [IO.Directory]::CreateDirectory("$PSScriptRoot/../release/installer-ui/$([guid]::NewGuid())")
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
Add-Type -AssemblyName UIAutomationClient
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class SetupWindow {
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window,IntPtr dc,int flags);
    [DllImport("user32.dll")] public static extern IntPtr GetLastActivePopup(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern int SendMessage(IntPtr hwnd,int message,int w,int l);
}
'@
function Save-Window($Handle,$Name) {
    $bitmap = [Drawing.Bitmap]::new(700,500)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    $dc = $graphics.GetHdc()
    try { $null = [SetupWindow]::PrintWindow($Handle,$dc,0) }
    finally { $graphics.ReleaseHdc($dc); $graphics.Dispose() }
    $bitmap.Save("$diagnostics/$Name.png")
    $bitmap.Dispose()
}
function Start-Setup {
    $start = [Diagnostics.ProcessStartInfo]::new("$work/probe.exe")
    $start.UseShellExecute = $false
    $start.Environment['LOCALAPPDATA'] = $work.FullName
    $start.Environment['BESTGEN_INSTALLER_TEST_URL'] = "http://127.0.0.1:$($listener.LocalEndpoint.Port)/private-probe-value"
    $null = $start.Environment.Remove('BESTGEN_UPDATE_RUNTIME')
    $null = $start.Environment.Remove('BESTGEN_INSTALLER_TEST_LOG')
    return [Diagnostics.Process]::Start($start)
}
function Send-Archive([byte[]]$Data, [switch]$Stall) {
    $accept = $listener.AcceptTcpClientAsync()
    if (!$accept.Wait(60000)) { throw 'No installer request.' }
    $stream = $accept.Result.GetStream()
    $stream.ReadTimeout = 5000
    $reader = [IO.StreamReader]::new($stream)
    while ($reader.ReadLine()) {}
    $stream.Write([Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Length: $($Data.Length)`r`nConnection: close`r`n`r`n"))
    if ($Stall) {
        $stream.Write($Data,0,[int]($Data.Length/2))
        return $stream
    }
    $stream.Write($Data)
    $stream.Close()
}
try {
    $listener.Start()
    $payload = "$work/payload"
    foreach ($file in 'bun.exe','scripts/start.ts','apps/studio/.next/BUILD_ID','apps/server/dist/index.js',
        'chrome/chrome-headless-shell.exe','ffmpeg/bin/ffmpeg.exe','ffmpeg/bin/ffprobe.exe') {
        $null = [IO.Directory]::CreateDirectory((Split-Path "$payload/$file"))
        [IO.File]::WriteAllText("$payload/$file",'test')
    }
    [IO.File]::WriteAllBytes("$payload/padding",[Security.Cryptography.RandomNumberGenerator]::GetBytes(2097152))
    tar.exe -czf "$work/archive.tar.gz" -C $payload .
    $bytes = [IO.File]::ReadAllBytes("$work/archive.tar.gz")
    $digest = (Get-FileHash "$work/archive.tar.gz").Hash
    $launcher = (Resolve-Path "$target/debug/bestgen-desktop.exe").Path
    & $nsis /V2 /INPUTCHARSET UTF8 "/DWORK=$work" "/DTAURI=$tauri" "/DLAUNCHER=$launcher" `
        "/DBESTGEN_RUNTIME_SHA256=$digest" "/DBESTGEN_RUNTIME_BYTES=$($bytes.Length)" "$PSScriptRoot/installer-ui.nsi"
    $logs = [IO.Directory]::CreateDirectory("$work/Bestgen-Installer")
    $expired = "$logs/setup-123.log"
    [IO.File]::WriteAllText($expired,'expired')
    [IO.File]::SetLastWriteTimeUtc($expired,[datetime]::UtcNow.AddDays(-9))
    $process = Start-Setup
    # Keep the HTTP response open until we have the main window (before the error dialog).
    $badStream = Send-Archive ([byte[]](1,2,3,4)) -Stall
    $process.Refresh()
    $main = $process.MainWindowHandle
    $badStream.Write([byte[]](3,4))
    $badStream.Close()
    $deadline = [datetime]::UtcNow.AddSeconds(12)
    do {
        $popup = [SetupWindow]::GetLastActivePopup($main)
        if ($popup -and $popup -ne $main) { break }
        Start-Sleep -Milliseconds 100
    } while ([datetime]::UtcNow -lt $deadline)
    $dialog = [Windows.Automation.AutomationElement]::FromHandle($popup)
    $controls = $dialog.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
    if (!(($controls | ForEach-Object {$_.Current.Name}) -match 'Copy diagnostics')) { throw 'Missing error or copy prompt.' }
    Save-Window $popup 'error'
    $no = $controls | Where-Object { $_.Current.AutomationId -eq '7' }
    if (!$no.Current.NativeWindowHandle) { throw 'No decline button.' }
    $null = [SetupWindow]::SendMessage($no.Current.NativeWindowHandle,245,0,0) # BM_CLICK
    Start-Sleep -Milliseconds 400
    if (Test-Path "$work/installed/bestgen.exe") { throw 'Bad digest was installed.' }
    if (!$process.HasExited) {
        $null = $process.CloseMainWindow()
        if (!$process.WaitForExit(3000)) { $process.Kill($true); $process.WaitForExit() }
    }
    if (Test-Path $expired) { throw 'Expired log kept.' }
    if (!(Select-String -Path "$logs/*.log" -Pattern 'stage=checksum-failed')) { throw 'Checksum error missing.' }

    $process = Start-Setup
    $stream = Send-Archive $bytes -Stall
    Start-Sleep -Seconds 3
    $process.Refresh()
    $main = $process.MainWindowHandle
    Save-Window $main 'progress'
    $window = [Windows.Automation.AutomationElement]::FromHandle($main)
    $list = $window.FindFirst([Windows.Automation.TreeScope]::Descendants,
        [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty,'1016'))
    if (!$list -or $list.Current.IsOffscreen -or [SetupWindow]::SendMessage($list.Current.NativeWindowHandle,4100,0,0) -lt 5) {
        throw 'No live progress in the visible details list.'
    }
    Send-Archive $bytes
    $stream.Close()
    if (!$process.WaitForExit(30000) -or $process.ExitCode) { throw 'Setup did not finish.' }
    $details = Get-Content "$work/details.txt" -Raw
    foreach ($pattern in '4[5-9]%|50%','timed out','attempt 2','Verifying Bestgen Studio \(SHA-256\)','downloaded and verified','Preparing and installing') {
        if ($details -notmatch $pattern) { throw "Missing UI text matching $pattern" }
    }
    if (!(Test-Path "$work/installed/bestgen.exe") -or
        (Get-FileHash "$work/installed/runtime/padding").Hash -ne (Get-FileHash "$payload/padding").Hash) {
        throw 'Missing or damaged installation.'
    }
    if ($logs.GetFiles('setup-*.log').Count -ne 2) { throw 'Expected independent setup logs.' }
    $events = Get-Content "$logs/*.log"
    foreach ($pattern in 'stage=progress','code=28','stage=verified','stage=installed','Bps=[1-9]') {
        if (!($events -match $pattern)) { throw "Missing event $pattern" }
    }
    if ($events -match 'private-probe-value|https?://|[A-Z]:\\') { throw 'Sensitive data in log.' }
    Write-Output 'PASS checksum failure, progress, stalled transfer, retry, verification, installation and diagnostics.'
    $diagnostics.Delete($true)
} catch {
    if ($process -and !$process.HasExited) { Save-Window $process.MainWindowHandle 'failure' }
    if ($logs) { Copy-Item "$logs/*.log" $diagnostics.FullName -ErrorAction SilentlyContinue }
    throw
} finally {
    $listener.Stop()
    if ($stream) { $stream.Close() }
    if ($process -and !$process.HasExited) { $process.Kill($true); $process.WaitForExit() }
    $work.Delete($true)
}
