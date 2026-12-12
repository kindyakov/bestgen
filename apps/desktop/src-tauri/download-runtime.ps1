param(
    [Parameter(Mandatory)][string] $Url,
    [Parameter(Mandatory)][string] $Sha256,
    [Parameter(Mandatory)][string] $Archive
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
    $downloadArgs = @(
        '--disable', '--fail', '--location', '--silent', '--show-error', '--proto', '=https,http',
        '--proto-redir', '=https', '--connect-timeout', '20', '--max-time', '1200',
        '--retry', '2', '--retry-max-time', '1200', '--output', $Archive, '--', $Url
    )
    if ($env:BESTGEN_UPDATE_RUNTIME) {
        [IO.File]::Copy($env:BESTGEN_UPDATE_RUNTIME, $Archive)
    } else {
        & $curl @downloadArgs
        if ($LASTEXITCODE -in 18, 56) {
            Write-Output "The download was interrupted (curl exit code $LASTEXITCODE). Retrying from the beginning."
            Start-Sleep -Seconds 1
            & $curl @downloadArgs
        }
        if ($LASTEXITCODE -ne 0) { throw "Download failed (curl exit code $LASTEXITCODE)." }
    }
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
} catch {
    Remove-Item -LiteralPath $Archive -ErrorAction SilentlyContinue
    Write-Output $_.Exception.Message
    exit 1
}
