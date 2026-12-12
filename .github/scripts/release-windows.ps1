#Requires -Version 7.4
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$repo = $env:GITHUB_REPOSITORY
$tag = $env:GITHUB_REF_NAME
if ($tag -cnotmatch '^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$') {
    throw 'Expected a version tag such as v0.1.0.'
}

$archive = 'Bestgen-windows-x64.zip'
$setup = 'Bestgen-windows-x64-setup.exe'
$runtime = 'Bestgen-windows-x64-runtime.tar.gz'
$names = @($archive, "$archive.sha256", $setup, "$setup.sha256", $runtime)
$tagJson = ConvertTo-Json -InputObject $tag -Compress

function Get-Release {
    gh api --paginate "repos/$repo/releases" --jq ".[] | select(.tag_name == $tagJson)" |
        ForEach-Object { ConvertFrom-Json -InputObject $_ }
}

$release = Get-Release
if (-not $release) {
    . "$PSScriptRoot/release-notes.ps1"
    $published = gh api --paginate "repos/$repo/releases" --jq '.[] | select(.draft == false) | .tag_name'
    $previous = git tag --merged "$env:GITHUB_SHA^" --sort=-version:refname |
        Where-Object { $_ -in $published -and $_ -cmatch '^v\d+\.\d+\.\d+(-preview\.\d+)?$' } |
        Select-Object -First 1
    $range = if ($previous) { "$previous..$env:GITHUB_SHA" } else { $env:GITHUB_SHA }
    $notes = Join-Path $env:RUNNER_TEMP 'release-notes.md'
    Get-ReleaseNotes (Get-ReleaseSubjects $range) | Set-Content -LiteralPath $notes -Encoding utf8
    $create = @('release', 'create', $tag, '--repo', $repo, '--draft', '--verify-tag', '--notes-file', $notes)
    if (($tag -split '\+', 2)[0].Contains('-')) { $create += '--prerelease' }
    gh @create
    $release = Get-Release
    if (-not $release.draft) { throw 'The draft release could not be found.' }
}

$download = Join-Path (Resolve-Path -LiteralPath 'release').Path 'verify-release'
[IO.Directory]::CreateDirectory($download) | Out-Null
$releaseEndpoint = "repos/$repo/releases/$($release.id)"

function Get-Assets {
    gh api --paginate "$releaseEndpoint/assets" --jq '.[] | {id, name, digest, state}' |
        ForEach-Object { ConvertFrom-Json -InputObject $_ }
}

function Save-Assets([string[]] $requested) {
    $assets = Get-Assets
    foreach ($name in $requested) {
        $asset = $assets | Where-Object name -CEQ $name
        if (-not $asset) { throw "Release $tag is missing $name." }
        gh api "repos/$repo/releases/assets/$($asset.id)" -H 'Accept: application/octet-stream' > (Join-Path $download $name)
    }
}

function Test-BuildProvenance([string[]] $requested) {
    foreach ($name in $requested) {
        gh attestation verify (Join-Path $download $name) --repo $repo `
            --signer-workflow "$repo/.github/workflows/windows.yml" `
            --source-ref "refs/tags/$tag" --source-digest $env:GITHUB_SHA
    }
}

function Test-NetworkSetup([switch] $Published) {
    $token = $env:GH_TOKEN
    Remove-Item Env:GH_TOKEN -ErrorAction SilentlyContinue
    try {
        $options = @(if ($Published) { '--published' })
        bun .github/scripts/test-desktop-installer.ts @options
    } finally {
        $env:GH_TOKEN = $token
    }
}

$env:BESTGEN_INSTALLER_ARTIFACTS = $download
$promoted = $false
if ($release.draft) {
    $assets = Get-Assets
    foreach ($name in $names) {
        $file = "release/$name"
        $digest = 'sha256:' + (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
        $asset = $assets | Where-Object name -CEQ $name
        if (-not $asset) {
            gh release upload $tag --repo $repo $file
        } elseif ($asset.state -ne 'uploaded' -or $asset.digest -ne $digest) {
            gh release upload $tag --repo $repo --clobber $file
        }
    }
    Save-Assets $names
    Test-BuildProvenance @($archive, $setup, $runtime)
    foreach ($name in @($archive, $setup)) {
        $expected = ((Get-Content -Raw -LiteralPath (Join-Path $download "$name.sha256")).Trim() -split '\s+')[0]
        if ((Get-FileHash -LiteralPath (Join-Path $download $name) -Algorithm SHA256).Hash -ne $expected) {
            throw "Draft checksum mismatch for $name."
        }
    }
    # Verify the exact bytes retrieved from the draft. Setup verifies the embedded runtime hash.
    Test-NetworkSetup
    gh api --method PATCH $releaseEndpoint -F draft=false --silent
    $promoted = $true
}

try {
    $version = [Uri]::EscapeDataString($tag)
    curl.exe --fail --silent --show-error --location --retry 3 --connect-timeout 20 --max-time 120 `
        --output (Join-Path $download $setup) "https://github.com/$repo/releases/download/$version/$setup"
    Test-BuildProvenance $setup
    Test-NetworkSetup -Published
} catch {
    if ($promoted) {
        try {
            gh api --method PATCH $releaseEndpoint -F draft=true --silent
        } catch {
            Write-Warning "GitHub did not return $tag to draft: $_"
        }
    }
    throw
}
