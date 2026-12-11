param([Parameter(Mandatory)][string] $File)

$ErrorActionPreference = 'Stop'
$signature = Get-AuthenticodeSignature -LiteralPath $File
if ($signature.Status -ne 'Valid' -or
    $signature.SignatureType -ne 'Authenticode' -or
    -not $signature.TimeStamperCertificate) {
    throw "Expected a valid, timestamped Authenticode signature on '$File'. Status: $($signature.Status)."
}
Write-Output "Verified Authenticode signature on '$File'. Publisher: $($signature.SignerCertificate.Subject)"
