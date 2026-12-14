param(
    [Parameter(Mandatory, ParameterSetName='Download')][string] $Url,
    [Parameter(Mandatory, ParameterSetName='Download')][string] $Sha256,
    [Parameter(Mandatory, ParameterSetName='Download')][string] $Archive,
    [long] $ExpectedBytes = 0,
    [switch] $Setup,
    [Parameter(Mandatory, ParameterSetName='Status')]
    [ValidateSet('installing','installed','install-failed','recovery-failed','copy')][string] $Stage
)

$ErrorActionPreference = 'Stop'
$log = $null
$clock = [Diagnostics.Stopwatch]::StartNew()
# Only fixed event names and numbers are persisted. Never store stderr, paths or URLs.
function Write-SetupEvent([string] $Name, [long] $Bytes = 0, [int] $Code = 0) {
    if (!$log) { return }
    try {
        $speed = if ($transfer) { [long]($Bytes / [Math]::Max(0.001, $transfer.Elapsed.TotalSeconds)) } else { 0 }
        $line = '{0:u} stage={1} elapsedMs={2} attempt={3} bytes={4} total={5} Bps={6} code={7}' -f
            [datetime]::UtcNow, $Name, $clock.ElapsedMilliseconds, [int]$attempt, $Bytes, $ExpectedBytes, $speed, $Code
        [IO.File]::AppendAllText($log, "$line`r`n")
    } catch { $script:log = $null }
}
if ($Setup -or $Stage) {
    try {
        $dir = [IO.Directory]::CreateDirectory((Join-Path $env:LOCALAPPDATA 'Bestgen-Installer'))
        # NSIS creates a new plugin directory for each run. Extracted files can have fixed timestamps.
        $session = [IO.Directory]::GetCreationTimeUtc($PSScriptRoot).Ticks
        $log = Join-Path $dir.FullName "setup-$session.log"
        if ($Stage -eq 'copy') {
            $lines = [IO.File]::ReadAllLines($log) | Where-Object {
                $_ -match '^\d{4}-\d\d-\d\d \d\d:\d\d:\d\dZ stage=[a-z-]+ elapsedMs=\d+ attempt=\d+ bytes=\d+ total=\d+ Bps=\d+ code=-?\d+$'
            }
            if (!$lines) { exit 1 }
            Set-Clipboard -Value ($lines -join "`r`n")
            exit 0
        }
        if (!$Stage) {
            foreach ($old in $dir.GetFiles('setup-*.log')) {
                if ($old.Name -match '^setup-\d+\.log$' -and $old.LastWriteTimeUtc -lt [datetime]::UtcNow.AddDays(-7)) {
                    $old.Delete()
                }
            }
        }
    } catch {
        if ($Stage -eq 'copy') { exit 1 }
        $log = $null
    }
    if ($Stage) { Write-SetupEvent $Stage; exit 0 }
}
$phase = 'prepare'
Write-SetupEvent $phase
try {
    # CI serves the same archive locally. The hash comes from Setup in both cases.
    if ($env:BESTGEN_INSTALLER_TEST_URL) {
        $testUrl = [uri] $env:BESTGEN_INSTALLER_TEST_URL
        if ($testUrl.Scheme -ne 'http' -or $testUrl.Host -ne '127.0.0.1') {
            throw 'The test download URL must use HTTP on 127.0.0.1.'
        }
        $Url = $testUrl.AbsoluteUri
    }

    $curl = Join-Path $env:SystemRoot 'System32/curl.exe'
    if ($env:BESTGEN_UPDATE_RUNTIME) {
        $phase = 'cache'
        Write-SetupEvent $phase
        [IO.File]::Copy($env:BESTGEN_UPDATE_RUNTIME, $Archive)
    } else {
        if ($Archive.Contains('"') -or $Url.Contains('"')) { throw 'Invalid download argument.' }
        $downloadArgs = @(
            '--fail', '--location', '--silent', '--show-error', '--proto', '=https,http',
            '--proto-redir', '=https', '--connect-timeout', '20',
            '--speed-limit', '1024', '--speed-time', '30', '--output', "`"$Archive`"", '--', "`"$Url`""
        )
        # Allow slow transfers, but share the two-hour limit across all attempts.
        $timer = [Diagnostics.Stopwatch]::StartNew()
        for ($attempt = 1; $attempt -le 3; $attempt++) {
            $phase = 'download'
            $transfer = [Diagnostics.Stopwatch]::StartNew()
            Write-SetupEvent 'connecting'
            $remaining = 7200 - [int]$timer.Elapsed.TotalSeconds
            if ($remaining -le 0) { throw 'Download exceeded the two-hour limit.' }
            Write-Output "Connecting to download Bestgen Studio (attempt $attempt of 3)..."
            $lastPercent = -1
            $start = [Diagnostics.ProcessStartInfo]::new($curl, "--disable --max-time $remaining " + ($downloadArgs -join ' '))
            $start.UseShellExecute = $false
            $start.CreateNoWindow = $true
            $process = [Diagnostics.Process]::Start($start)
            try {
                while (!$process.WaitForExit(1000)) {
                    if (![IO.File]::Exists($Archive)) { continue }
                    $bytes = [IO.FileInfo]::new($Archive).Length
                    if ($ExpectedBytes -le 0) { continue }
                    $percent = [Math]::Min(99.0, [Math]::Floor(100.0 * $bytes / $ExpectedBytes))
                    if ($percent -ne $lastPercent) {
                        Write-SetupEvent 'progress' $bytes
                        Write-Output ("Downloading Bestgen Studio: {0}% ({1:N1} of {2:N1} MiB)" -f $percent, ($bytes / 1MB), ($ExpectedBytes / 1MB))
                        $lastPercent = $percent
                    }
                }
                $code = $process.ExitCode
            } finally {
                $process.Dispose()
            }
            $received = if ([IO.File]::Exists($Archive)) { [IO.FileInfo]::new($Archive).Length } else { 0 }
            Write-SetupEvent 'transfer' $received $code
            if ($code -eq 0) { break }
            if ($code -eq 28) {
                Write-Output 'Download timed out. Check your connection to GitHub.'
            }
            if ($attempt -eq 3 -or $code -notin 5, 6, 7, 18, 22, 28, 52, 55, 56) {
                throw "Download failed (curl exit code $code)."
            }
            Write-Output "Download interrupted (curl exit code $code). Retrying from the beginning."
            Remove-Item -LiteralPath $Archive -ErrorAction SilentlyContinue
            Start-Sleep -Seconds $attempt
        }
    }
    $phase = 'verify'
    Write-SetupEvent $phase ([IO.FileInfo]::new($Archive).Length)
    Write-Output 'Download complete. Verifying Bestgen Studio (SHA-256)...'
    $algorithm = [Security.Cryptography.SHA256]::Create()
    try {
        $archiveStream = [IO.File]::OpenRead($Archive)
        try {
            $actualSha256 = [BitConverter]::ToString($algorithm.ComputeHash($archiveStream)).Replace('-', '')
        } finally {
            $archiveStream.Dispose()
        }
    } finally {
        $algorithm.Dispose()
    }
    if ($actualSha256 -ne $Sha256) {
        $phase = 'checksum'
        throw 'Bestgen Studio archive SHA-256 mismatch.'
    }
    Write-SetupEvent 'verified' ([IO.FileInfo]::new($Archive).Length)
    Write-Output 'Bestgen Studio archive downloaded and verified.'
    exit 0
} catch {
    Write-SetupEvent "$phase-failed" 0 ($_.Exception.HResult)
    Remove-Item -LiteralPath $Archive -ErrorAction SilentlyContinue
    Write-Output $_.Exception.Message
    exit 1
}
