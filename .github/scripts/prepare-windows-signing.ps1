#Requires -Version 7.4
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

if ($env:SIGNING_ENDPOINT -notmatch '^https://[a-z0-9-]+\.codesigning\.azure\.net/?$' -or
    [string]::IsNullOrWhiteSpace($env:SIGNING_ACCOUNT) -or
    [string]::IsNullOrWhiteSpace($env:SIGNING_PROFILE)) {
    throw 'Set AZURE_SIGNING_ENDPOINT, AZURE_SIGNING_ACCOUNT and AZURE_SIGNING_PROFILE in the windows-signing environment.'
}

$tools = Join-Path $env:RUNNER_TEMP 'bestgen-signing'
$signTool = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin\10.0.26100.0\x64\signtool.exe'
if (-not (Test-Path -LiteralPath $signTool -PathType Leaf)) {
    throw 'SignTool from Windows SDK 10.0.26100.0 is required on the signing runner.'
}

nuget install Microsoft.ArtifactSigning.Client -Version 1.0.151 -ExcludeVersion -NonInteractive -Source https://api.nuget.org/v3/index.json -OutputDirectory $tools
$dlib = Join-Path $tools 'Microsoft.ArtifactSigning.Client\bin\x64\Azure.CodeSigning.Dlib.dll'
if (-not (Test-Path -LiteralPath $dlib -PathType Leaf)) {
    throw 'The Artifact Signing client package did not contain the x64 SignTool plugin.'
}

$metadata = Join-Path $tools 'metadata.json'
@{
    Endpoint = $env:SIGNING_ENDPOINT
    CodeSigningAccountName = $env:SIGNING_ACCOUNT
    CertificateProfileName = $env:SIGNING_PROFILE
} | ConvertTo-Json | Set-Content -LiteralPath $metadata -Encoding utf8

@(
    "BESTGEN_WINDOWS_SIGNTOOL=$signTool"
    "BESTGEN_WINDOWS_SIGNING_DLIB=$dlib"
    "BESTGEN_WINDOWS_SIGNING_METADATA=$metadata"
    'AZURE_TOKEN_CREDENTIALS=AzureCliCredential'
) | Add-Content -LiteralPath $env:GITHUB_ENV -Encoding utf8
