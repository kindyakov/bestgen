param(
    [Parameter(Mandatory)][string] $Url,
    [Parameter(Mandatory)][string] $Sha256,
    [Parameter(Mandatory)][string] $Archive,
    [long] $ExpectedBytes = 0
)

$ErrorActionPreference = 'Stop'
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
                    if ($ExpectedBytes -le 0 -or ![IO.File]::Exists($Archive)) { continue }
                    $bytes = [IO.FileInfo]::new($Archive).Length
                    $percent = [Math]::Min(99.0, [Math]::Floor(100.0 * $bytes / $ExpectedBytes))
                    if ($percent -ne $lastPercent) {
                        Write-Output ("Downloading Bestgen Studio: {0}% ({1:N1} of {2:N1} MiB)" -f $percent, ($bytes / 1MB), ($ExpectedBytes / 1MB))
                        $lastPercent = $percent
                    }
                }
                $code = $process.ExitCode
            } finally {
                $process.Dispose()
            }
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
        throw 'Bestgen Studio archive SHA-256 mismatch.'
    }
    Write-Output 'Bestgen Studio archive downloaded and verified.'
    exit 0
} catch {
    Remove-Item -LiteralPath $Archive -ErrorAction SilentlyContinue
    Write-Output $_.Exception.Message
    exit 1
}
