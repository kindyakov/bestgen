param(
    [Parameter(Mandatory)][string] $Destination,
    [Parameter(Mandatory)][string] $Installer,
    [Parameter(Mandatory)][string] $Ports,
    [Parameter(Mandatory)][uint16] $WorkerPort,
    [string] $RuntimeServer,
    [string] $UpdateVersion
)

$ErrorActionPreference = 'Stop'
$signatureCheck = Join-Path $PSScriptRoot '../../scripts/verify-windows-signature.ps1'
if ($env:BESTGEN_REQUIRE_WINDOWS_SIGNATURE -eq '1') {
    & $signatureCheck $Installer
}
$Destination = [IO.Path]::GetFullPath($Destination)
if (Test-Path -LiteralPath $Destination) { throw 'The smoke test destination already exists.' }

$smokeLock = [Threading.Mutex]::new($false, 'Local\BestgenInstallerSmoke')
if (-not $smokeLock.WaitOne(0)) { throw 'Another installer smoke test is running.' }
$uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Bestgen'
$installKey = 'HKCU:\Software\bestgen\Bestgen'
$previousLocation = if (Test-Path -LiteralPath $installKey) {
    (Get-Item -LiteralPath $installKey).GetValue('')
} else { $null }
$startMenu = [Environment]::GetFolderPath('Programs')
foreach ($existing in @($uninstallKey, (Join-Path $startMenu 'Bestgen.lnk'))) {
    if (Test-Path -LiteralPath $existing) {
        throw 'Bestgen is already installed in this profile. Run smoke in a separate Windows profile.'
    }
}
if ($previousLocation -and (Test-Path -LiteralPath (Join-Path $previousLocation 'bestgen.exe'))) {
    throw 'Bestgen is already installed in this profile. Run smoke in a separate Windows profile.'
}

$workspace = Split-Path -Parent $Destination
$state = Join-Path $workspace 'Bestgen settings'
$project = Join-Path $workspace 'Video project'
$userFile = Join-Path $state 'preserve.txt'
$projectFile = Join-Path $project 'scenario.md'
$runtime = Join-Path $Destination 'runtime'
$desktopPorts = @($Ports.Split(',') | ForEach-Object { [uint16] $_ })
$env:BESTGEN_INSTALLER_TEST_LOG = Join-Path $workspace 'setup.log'

function Get-ListeningPorts {
    [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
        ForEach-Object Port
}

function Assert-PortsReleased([uint16[]] $ExpectedPorts) {
    $deadline = (Get-Date).AddSeconds(10)
    do {
        $listeners = @(Get-ListeningPorts | Where-Object { $_ -in $ExpectedPorts })
        if ($listeners.Count -eq 0) { return }
        Start-Sleep -Milliseconds 250
    } while ((Get-Date) -lt $deadline)
    throw 'A Bestgen process still listens after the application exited.'
}

function Invoke-Setup([string] $Payload, [int] $ExpectedExitCode = 0) {
    if ($RuntimeServer) {
        $env:BESTGEN_INSTALLER_TEST_URL = "$RuntimeServer/$Payload"
    } else {
        Remove-Item Env:BESTGEN_INSTALLER_TEST_URL -ErrorAction SilentlyContinue
    }
    [IO.File]::WriteAllText($env:BESTGEN_INSTALLER_TEST_LOG, '')
    Write-Output "Running Setup ($Payload), expecting exit code $ExpectedExitCode."
    $options = if ($env:BESTGEN_UPDATE_RUNTIME) {
        & (Join-Path $PSScriptRoot '../../apps/desktop/src-tauri/update-arguments.ps1') $Destination
    } else { '/S', "/D=$Destination" }
    $installation = Start-Process -FilePath $Installer -ArgumentList $options -WindowStyle Hidden -Wait -PassThru
    if ($installation.ExitCode -ne $ExpectedExitCode) {
        Get-Content -LiteralPath $env:BESTGEN_INSTALLER_TEST_LOG
        throw "Bestgen Setup ($Payload) exited with code $($installation.ExitCode), expected $ExpectedExitCode."
    }
}

try {
    if ($RuntimeServer) {
        Invoke-Setup 'incorrect' 1
        foreach ($name in 'runtime', 'runtime.installing', 'bestgen.exe', 'uninstall.exe') {
            if (Test-Path -LiteralPath (Join-Path $Destination $name)) { throw "Failed download left $name behind." }
        }
        if (Test-Path -LiteralPath $uninstallKey) { throw 'Failed download registered Bestgen.' }
    }
    Invoke-Setup 'runtime'
    if ($env:BESTGEN_REQUIRE_WINDOWS_SIGNATURE -eq '1') {
        & $signatureCheck (Join-Path $Destination 'bestgen.exe')
        & $signatureCheck (Join-Path $Destination 'uninstall.exe')
    }
    foreach ($name in 'bun.exe', 'chrome/chrome-headless-shell.exe', 'ffmpeg/bin/ffmpeg.exe', 'ffmpeg/bin/ffprobe.exe') {
        if (-not (Test-Path -LiteralPath (Join-Path $runtime $name) -PathType Leaf)) {
            throw "Downloaded runtime is missing $name."
        }
    }
    $null = [IO.Directory]::CreateDirectory($state)
    $null = [IO.Directory]::CreateDirectory($project)
    [IO.File]::WriteAllText($userFile, 'Preserve user files')
    [IO.File]::WriteAllText($projectFile, 'Preserve the video project')
    $composition = Join-Path $project 'index.html'
    $compositionContent = '<!doctype html><html><body><main data-composition-id="main" data-duration="5" data-width="1080" data-height="1920" data-fps="30" data-no-timeline>Bestgen</main></body></html>'
    [IO.File]::WriteAllText($composition, $compositionContent)
    $settings = Join-Path $state 'narration-settings.json'
    $settingsContent = '{"provider":"routerai","providers":{"routerai":{"model":"smoke-model","voice":"smoke-voice"}}}'
    [IO.File]::WriteAllText($settings, $settingsContent)
    if ($RuntimeServer) {
        $sentinel = Join-Path $runtime 'previous-runtime.txt'
        [IO.File]::WriteAllText($sentinel, 'Previous runtime')
        # Exercise the version change using the same installed runtime fixture.
        Set-ItemProperty -LiteralPath $uninstallKey -Name DisplayVersion -Value '0.0.0'
        Invoke-Setup 'missing' 1
        if ((Get-ItemPropertyValue -LiteralPath $uninstallKey -Name DisplayVersion) -ne '0.0.0' -or
            -not (Test-Path -LiteralPath $sentinel)) {
            throw 'A failed update changed the existing installation.'
        }

        $broken = Join-Path $workspace 'Broken runtime fixture'
        $null = [IO.Directory]::CreateDirectory($broken)
        $helper = Join-Path $broken 'bestgen.exe'
        Copy-Item -LiteralPath (Join-Path $Destination 'bestgen.exe') -Destination $helper
        [IO.File]::WriteAllText((Join-Path $broken 'bestgen-runtime.tar.gz'), 'invalid tar')
        $extraction = Start-Process -FilePath $helper -ArgumentList '--install-runtime', "`"$Destination`"" -WindowStyle Hidden -Wait -PassThru
        if ($extraction.ExitCode -ne 1 -or -not (Test-Path -LiteralPath $sentinel) -or
            (Test-Path -LiteralPath (Join-Path $Destination 'runtime.installing'))) {
            throw 'A failed extraction changed the existing runtime or left staging behind.'
        }

        # Model interruption after publishing the new runtime and before replacing the launcher.
        $staging = Join-Path $Destination 'runtime.installing'
        $previous = Join-Path $staging 'previous'
        [IO.Directory]::CreateDirectory($staging) | Out-Null
        [IO.File]::WriteAllText((Join-Path $staging '.bestgen-runtime'), '')
        Copy-Item -LiteralPath $helper -Destination (Join-Path $staging 'bestgen.exe')
        $resolvedRuntime = (Resolve-Path -LiteralPath $runtime).Path
        $resolvedDestination = (Resolve-Path -LiteralPath $Destination).Path
        if ((Split-Path -Parent $resolvedRuntime) -ne $resolvedDestination -or
            (Split-Path -Parent (Resolve-Path -LiteralPath $staging).Path) -ne $resolvedDestination) {
            throw 'Unexpected runtime recovery fixture path.'
        }
        [IO.Directory]::Move($resolvedRuntime, $previous)
        [IO.Directory]::CreateDirectory($runtime) | Out-Null
        [IO.File]::WriteAllText((Join-Path $runtime '.bestgen-runtime'), '')
        Invoke-Setup 'missing' 1
        if (-not (Test-Path -LiteralPath $sentinel) -or (Test-Path -LiteralPath $staging)) {
            throw 'An interrupted update did not restore the previous runtime before downloading.'
        }

        Invoke-Setup 'runtime'
        if (Test-Path -LiteralPath $sentinel) { throw 'Network update did not replace the runtime.' }
        [IO.File]::WriteAllText($sentinel, 'Previous runtime')
        Set-ItemProperty -LiteralPath $uninstallKey -Name DisplayVersion -Value '0.0.0'
        try {
            $env:BESTGEN_UPDATE_RUNTIME = Join-Path $broken 'bestgen-runtime.tar.gz'
            Invoke-Setup 'offline' 1
            if (-not (Test-Path -LiteralPath $sentinel)) { throw 'Corrupt cached update replaced the runtime.' }
            $env:BESTGEN_UPDATE_RUNTIME = Join-Path (Split-Path -Parent $Installer) 'Bestgen-windows-x64-runtime.tar.gz'
            Invoke-Setup 'offline'
        } finally {
            Remove-Item Env:BESTGEN_UPDATE_RUNTIME -ErrorAction SilentlyContinue
        }
        if ((Get-ItemPropertyValue -LiteralPath $uninstallKey -Name DisplayVersion) -eq '0.0.0' -or
            (Test-Path -LiteralPath $sentinel) -or
            [IO.File]::ReadAllText($projectFile) -ne 'Preserve the video project' -or
            [IO.File]::ReadAllText($settings) -ne $settingsContent) {
            throw 'The updated installation did not preserve the project and user settings.'
        }
        Write-Output 'Download and extraction failures preserved the previous version. Update preserved the project and settings.'
    }

    $env:BESTGEN_STATE_DIR = $state
    $env:BESTGEN_CODEX_PATH = Join-Path $Destination 'missing-codex.exe'
    $env:BESTGEN_CLAUDE_PATH = Join-Path $Destination 'missing-claude.exe'
    $env:BESTGEN_EXPECT_MISSING_AGENTS = '1'
    $env:TMP = Join-Path $workspace 'scratch'
    $env:TEMP = $env:TMP
    [IO.Directory]::CreateDirectory($env:TEMP) | Out-Null
    $log = Join-Path $env:LOCALAPPDATA 'dev.bestgen.desktop/logs/studio.log'
    if ($UpdateVersion) {
        $exe = Join-Path $Destination 'bestgen.exe'
        $registeredVersion = Get-ItemPropertyValue -LiteralPath $uninstallKey -Name DisplayVersion
        Set-ItemProperty -LiteralPath $uninstallKey -Name DisplayVersion -Value '0.0.0'
        Remove-Item Env:BESTGEN_INSTALLER_TEST_URL -ErrorAction SilentlyContinue
        try {
            & bun (Join-Path $PSScriptRoot 'test-desktop-update.ts') $Destination (Split-Path -Parent $Installer) $UpdateVersion
            if ($LASTEXITCODE) {
                throw 'WebView2 in-app update failed.'
            }
            if ((Get-ItemPropertyValue -LiteralPath $uninstallKey -Name DisplayVersion) -ne $registeredVersion -or
                (Get-Item -LiteralPath $installKey).GetValue('') -ne $Destination -or
                [IO.File]::ReadAllText($projectFile) -ne 'Preserve the video project' -or
                [IO.File]::ReadAllText($composition) -ne $compositionContent -or
                [IO.File]::ReadAllText($settings) -ne $settingsContent) {
                throw 'Update did not preserve the install path, registration, project or user settings.'
            }
        } finally {
            foreach ($process in @(Get-Process bestgen -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe -and $_.MainWindowHandle })) {
                if (-not $process.CloseMainWindow() -or -not $process.WaitForExit(15000)) {
                    $process.Kill()
                    $process.WaitForExit()
                }
            }
        }
        Assert-PortsReleased $desktopPorts
    }
    if ($RuntimeServer) {
        # Exercise abrupt window-process termination with the optional chat port already in use.
        $studioPorts = @($desktopPorts | Where-Object { $_ -ne $WorkerPort })
        $occupied = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $WorkerPort)
        $exportEvent = '"msg":"export.started"'
        $earlierExports = @(Select-String -LiteralPath $log -SimpleMatch $exportEvent -ErrorAction SilentlyContinue).Count
        $occupied.Start()
        try {
            $interrupted = Start-Process -FilePath (Join-Path $Destination 'bestgen.exe') -ArgumentList '--smoke' -WindowStyle Hidden -PassThru
            try {
                $deadline = (Get-Date).AddSeconds(45)
                do {
                    if ($interrupted.HasExited) { throw 'Studio did not start with the WorkerDeck port occupied.' }
                    $exports = @(Select-String -LiteralPath $log -SimpleMatch $exportEvent -ErrorAction SilentlyContinue).Count
                    if ($exports -gt $earlierExports) { break }
                    Start-Sleep -Milliseconds 250
                } while ((Get-Date) -lt $deadline)
                if ($exports -le $earlierExports) {
                    throw 'Studio did not start an export before the forced termination test.'
                }
            } finally {
                if (-not $interrupted.HasExited) {
                    Stop-Process -Id $interrupted.Id -Force
                    $interrupted.WaitForExit()
                }
            }
            Assert-PortsReleased $studioPorts
        } finally {
            $occupied.Stop()
        }
        Write-Output 'Studio started exporting with the WorkerDeck port occupied and released its ports after forced termination.'
    }

    $app = Start-Process -FilePath (Join-Path $Destination 'bestgen.exe') -ArgumentList '--smoke' -WindowStyle Hidden -PassThru
    if (-not $app.WaitForExit(300000)) {
        Stop-Process -Id $app.Id -Force
        throw 'Installed Bestgen smoke test exceeded five minutes.'
    }
    if ($app.ExitCode -ne 0) {
        if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Tail 70 }
        throw "Installed Bestgen smoke test exited with code $($app.ExitCode)."
    }

    Assert-PortsReleased $desktopPorts

    if ($env:BESTGEN_CLAY_VARIANT) {
        $env:BESTGEN_DESKTOP_EXE = Join-Path $Destination 'bestgen.exe'
        bun run test:clay:windows $env:BESTGEN_CLAY_VARIANT
        if ($LASTEXITCODE) { throw 'Full Clay export failed.' }
        Assert-PortsReleased $desktopPorts
    }

    $longDirectory = $runtime
    foreach ($segment in 1..5) {
        $longDirectory = Join-Path $longDirectory ('uninstall-' + ($segment.ToString() * 65))
    }
    $longFile = Join-Path $longDirectory 'fixture.txt'
    $null = [IO.Directory]::CreateDirectory("\\?\$longDirectory")
    [IO.File]::WriteAllText("\\?\$longFile", 'Long path uninstall fixture')
    $null = New-Item -ItemType Junction -Path (Join-Path $runtime 'smoke-junction') -Target $state
    # The uninstaller must still work if the launcher is missing.
    Remove-Item -LiteralPath (Join-Path $Destination 'bestgen.exe') -Force
} finally {
    $uninstaller = Join-Path $Destination 'uninstall.exe'
    if (Test-Path -LiteralPath $uninstaller) {
        $removal = Start-Process -FilePath $uninstaller -ArgumentList '/S' -WindowStyle Hidden -Wait -PassThru
        if ($removal.ExitCode -ne 0) { throw "Bestgen uninstaller exited with code $($removal.ExitCode)." }
    }
    if ((Test-Path -LiteralPath $installKey) -and
        (Get-Item -LiteralPath $installKey).GetValue('') -eq $Destination) {
        $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\bestgen\Bestgen', $true)
        try {
            if ($null -ne $previousLocation) {
                $key.SetValue('', $previousLocation)
            } else {
                $key.DeleteValue('', $false)
            }
        } finally {
            $key.Dispose()
        }
    }
    $smokeLock.Dispose()
}

foreach ($name in 'runtime', 'runtime.installing', 'bestgen.exe', 'uninstall.exe') {
    if (Test-Path -LiteralPath (Join-Path $Destination $name)) { throw "Uninstall left $name behind." }
}
if ([IO.File]::ReadAllText($userFile) -ne 'Preserve user files') { throw 'Uninstall changed user files.' }
Write-Output "Installed Bestgen smoke test passed, including uninstall without bestgen.exe, with a $($longFile.Length)-character file path and a junction."
