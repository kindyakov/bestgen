param([switch] $UpdateTest)
$ErrorActionPreference = 'Stop'
if ($env:BESTGEN_TEST_RUNNER -ne 'github-hosted') { throw 'Only for disposable GitHub runners.' }

# Elevated WebView2 can ignore environment overrides on windows-2025 (runner-images#14738).
$key = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
if (!(Test-Path -LiteralPath $key)) { New-Item -Path $key -Force | Out-Null }
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$listener.Start()
try { $env:BESTGEN_TEST_CDP_PORT = [string]$listener.LocalEndpoint.Port }
finally { $listener.Stop() }
$options = @(if ($UpdateTest) { '--update' })
New-ItemProperty -LiteralPath $key -Name 'bestgen.exe' -PropertyType String -Value "--remote-debugging-port=$env:BESTGEN_TEST_CDP_PORT" | Out-Null
try {
    bun .github/scripts/test-desktop-installer.ts @options
    if ($LASTEXITCODE) { throw "Windows installer test exited with $LASTEXITCODE." }
} finally {
    Remove-ItemProperty -LiteralPath $key -Name 'bestgen.exe'
    Remove-Item Env:BESTGEN_TEST_CDP_PORT
}
