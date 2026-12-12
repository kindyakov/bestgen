$ErrorActionPreference = 'Stop'
$failed = $false
$paths = '.github/scripts','apps/desktop','scripts' | ForEach-Object { Join-Path $PSScriptRoot "../$_" }
$files = Get-ChildItem -LiteralPath $paths -Recurse -File -Filter '*.ps1' |
    Where-Object { $_.FullName -notmatch '[\\/](target|node_modules)[\\/]' }
foreach ($script in $files) {
    $errors = $null
    $null = [System.Management.Automation.Language.Parser]::ParseFile($script.FullName, [ref]$null, [ref]$errors)
    foreach ($errorRecord in $errors) {
        $failed = $true
        Write-Output "$($script.FullName):$($errorRecord.Extent.StartLineNumber) $($errorRecord.Message)"
    }
}
if ($failed) { throw 'PowerShell syntax check failed.' }
Write-Output "Parsed $($files.Count) PowerShell scripts."
