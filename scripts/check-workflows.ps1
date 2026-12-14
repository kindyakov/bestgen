#Requires -Version 7.4
$ErrorActionPreference = 'Stop'
$version = '1.7.12'
$sha = '6e7241b51e6817ea6a047693d8e6fed13b31819c9a0dd6c5a726e1592d22f6e9'
$work = [IO.Directory]::CreateTempSubdirectory('bestgen-actionlint-')
try {
    $archive = Join-Path $work.FullName 'actionlint.zip'
    Invoke-WebRequest "https://github.com/rhysd/actionlint/releases/download/v$version/actionlint_${version}_windows_amd64.zip" -OutFile $archive -TimeoutSec 60
    if ((Get-FileHash $archive).Hash -ne $sha) { throw 'Unexpected actionlint checksum.' }
    Expand-Archive -LiteralPath $archive -DestinationPath $work.FullName
    # 1.7.12 predates GitHub's concurrency.queue. The workflow contract test checks its value.
    & "$work/actionlint.exe" -ignore '^unexpected key "queue" for "concurrency" section\.' -shellcheck '' -pyflakes '' (Get-ChildItem "$PSScriptRoot/../.github/workflows" -File -Include '*.yml','*.yaml' -Recurse).FullName
    if ($LASTEXITCODE) { throw 'Invalid GitHub Actions workflow.' }
} finally {
    $work.Delete($true)
}
