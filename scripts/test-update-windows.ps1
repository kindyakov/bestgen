#Requires -Version 7.2
param(
    [switch] $ProbeFailure,
    [string] $RuntimeArchive,
    [ValidatePattern('^[0-9a-fA-F]{64}$')][string] $RuntimeSha256
)

$ErrorActionPreference = 'Stop'
if ([bool]$RuntimeArchive -ne [bool]$RuntimeSha256) { throw 'Pass both -RuntimeArchive and -RuntimeSha256.' }
if (-not $IsWindows -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64') { throw 'Windows x64 required.' }
Set-Location (Join-Path $PSScriptRoot '..')
$cache = Join-Path $env:LOCALAPPDATA 'BestgenTestCache/update'
$null = [IO.Directory]::CreateDirectory($cache)
if (Test-Path -LiteralPath "$cache/cargo/bin/cargo.exe") {
    $env:CARGO_HOME = "$cache/cargo"
    $env:RUSTUP_HOME = "$cache/rust"
    $env:Path = "$cache/cargo/bin;$env:Path"
}
$env:CARGO_TARGET_DIR = "$cache/target"
$env:BESTGEN_INSTALLER_TEST_URL = $null
$env:BESTGEN_UPDATE_RUNTIME = $null
$env:BESTGEN_UPDATE_TARGET = $null
$env:BESTGEN_EXPECT_MISSING_AGENTS = '1'
$nsis = $env:BESTGEN_MAKENSIS ?? "$env:LOCALAPPDATA/tauri/NSIS-3.13/makensis.exe"
if (-not (Test-Path -LiteralPath $nsis -PathType Leaf)) { throw 'Set BESTGEN_MAKENSIS to the path to makensis.exe (NSIS 3).' }
foreach ($tool in 'bun', 'cargo', 'rustc', 'tar.exe', 'curl.exe') {
    $null = Get-Command $tool -CommandType Application
}
& rustc --version
if ($LASTEXITCODE) { throw 'Install Rust for MSVC and the Visual Studio C++ Build Tools.' }
if (Get-Process bestgen -ErrorAction SilentlyContinue) { throw 'Close Bestgen before the WebView2 test.' }
$ports = bun -e "import { desktopPorts } from './scripts/desktop-ports'; process.stdout.write(JSON.stringify(Object.values(desktopPorts)))"
if ($LASTEXITCODE) { throw 'Cannot read desktop port configuration.' }
foreach ($port in ($ports | ConvertFrom-Json)) {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, [int]$port)
    try { $listener.Start() } catch { throw "Port $port is already in use." } finally { $listener.Stop() }
}
$archive = 'Bestgen-windows-x64-runtime.tar.gz'
$sha = 'af2aa4d22a2317df6546be52a8ab5021053d944ec4e4e68d3ff494d884c0c5f0'
$base = Join-Path $cache "$sha.tar.gz"
$tauri = (Resolve-Path 'apps/desktop/src-tauri').Path
$parent = [IO.Directory]::CreateTempSubdirectory('bestgen-installer-').FullName
$install = Join-Path $parent 'Bestgen Тест'
$exe = Join-Path $install 'bestgen.exe'
$env:BESTGEN_STATE_DIR = Join-Path $parent 'Bestgen settings'
$env:BESTGEN_CODEX_PATH = Join-Path $install 'missing-codex.exe'
$env:BESTGEN_CLAUDE_PATH = Join-Path $install 'missing-claude.exe'
$env:BESTGEN_INSTALLER_TEST_LOG = Join-Path $parent 'setup.log'
$project = Join-Path $parent 'Video project'
$version = '0.1.0-preview.9'
try {
    if ($RuntimeArchive) {
        Copy-Item -LiteralPath $RuntimeArchive -Destination "$parent/$archive"
        if ((Get-FileHash -LiteralPath "$parent/$archive").Hash -ne $RuntimeSha256) { throw 'Test runtime checksum mismatch.' }
    } elseif (!(Test-Path -LiteralPath $base) -or (Get-FileHash -LiteralPath $base).Hash -ne $sha) {
        & "$tauri/download-runtime.ps1" -Url "https://github.com/kindyakov/bestgen/releases/download/v0.1.0-preview.8/$archive" -Sha256 $sha -Archive "$parent/base.tar.gz"
        if ($LASTEXITCODE) { throw 'Could not verify the base runtime.' }
        Move-Item -LiteralPath "$parent/base.tar.gz" -Destination $base -Force
    }
    $env:TAURI_CONFIG = @{version = $version} | ConvertTo-Json -Compress
    cargo build --locked --manifest-path "$tauri/Cargo.toml"
    if ($LASTEXITCODE) { throw 'Desktop build failed.' }
    $env:TAURI_CONFIG = $null
    if (!$RuntimeArchive) {
        bun scripts/package-desktop.ts --update-fixture $base "$parent/$archive"
        if ($LASTEXITCODE) { throw 'Runtime build failed.' }
    }

    $runtime = Join-Path $install 'runtime'
    $null = New-Item $project,$env:BESTGEN_STATE_DIR,$runtime -ItemType Directory
    tar.exe -xf "$parent/$archive" -C $runtime
    if ($LASTEXITCODE) { throw 'Runtime extraction failed.' }
    $null = New-Item "$runtime/.bestgen-runtime","$install/uninstall.exe" -ItemType File
    Copy-Item -LiteralPath "$env:CARGO_TARGET_DIR/debug/bestgen-desktop.exe" -Destination $exe
    $digest = (Get-FileHash -LiteralPath "$parent/$archive").Hash
    $env:BESTGEN_UPDATE_TARGET = $install
    & $nsis /V2 /INPUTCHARSET UTF8 "/DWORK=$parent" "/DTAURI=$tauri" "/DBESTGEN_RUNTIME_SHA256=$digest" "$PSScriptRoot/update-fixture.nsi"
    if ($LASTEXITCODE) { throw 'NSIS fixture build failed.' }

    $settings = Join-Path $env:BESTGEN_STATE_DIR 'narration-settings.json'
    $content = '{"provider":"routerai","providers":{"routerai":{"model":"smoke-model","voice":"smoke-voice"}}}'
    [IO.File]::WriteAllText($settings,$content)
    [IO.File]::WriteAllText("$project/scenario.md",'Preserve the video project')
    [IO.File]::WriteAllText("$project/index.html",'<!doctype html><html><body><main data-composition-id="main" data-duration="5" data-width="1080" data-height="1920" data-fps="30" data-no-timeline>Bestgen</main></body></html>')
    $flags = if ($ProbeFailure) { '--probe-failure' }
    bun .github/scripts/test-desktop-update.ts $install $parent $version $flags
    if ($LASTEXITCODE) { throw 'WebView2 update failed.' }
    if ([IO.File]::ReadAllText("$project/scenario.md") -ne 'Preserve the video project' -or
        [IO.File]::ReadAllText($settings) -ne $content) { throw 'User data changed.' }
} finally {
    foreach ($process in @(Get-Process bestgen -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })) {
        if (-not $process.CloseMainWindow() -or -not $process.WaitForExit(15000)) {
            $process.Kill()
            $process.WaitForExit()
        }
    }
    if ((Resolve-Path -LiteralPath $parent).Path -ne $parent -or
        [IO.Path]::GetDirectoryName($parent) -ne [IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetTempPath()) -or
        [IO.Path]::GetFileName($parent) -notlike 'bestgen-installer-*') { throw 'Unexpected temporary directory.' }
    for ($i = 0; ; $i++) {
        try {
            [IO.Directory]::Delete($parent, $true)
            break
        } catch [IO.IOException] {
            if ($i -ge 10) { throw }
            Start-Sleep -Seconds 1
        }
    }
}
