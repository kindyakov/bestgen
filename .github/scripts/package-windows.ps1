$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$output = Join-Path $root 'release'
$stage = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) "bestgen-$([guid]::NewGuid())")
$stagePath = $stage.FullName

try {
    $snapshot = Join-Path $stagePath 'tracked.tar'
    $payload = New-Item -ItemType Directory -Path (Join-Path $stagePath 'payload')
    $paths = @(
        'package.json', 'bun.lock', 'bunfig.toml', 'tsconfig.base.json', 'tsconfig.json',
        'apps/server', 'apps/studio', 'packages', 'scripts/start.ts', 'README.md'
    )
    git -C $root archive --format=tar --output=$snapshot HEAD @paths
    tar.exe -xf $snapshot -C $payload.FullName

    foreach ($path in 'apps/server/dist', 'apps/studio/.next') {
        $destination = Join-Path $payload.FullName (Split-Path -Parent $path)
        Copy-Item -LiteralPath (Join-Path $root $path) -Destination $destination -Recurse
    }

    New-Item -ItemType Directory -Path $output -Force | Out-Null
    $name = 'Bestgen-windows-x64.zip'
    $archive = Join-Path $output $name
    tar.exe -caf $archive --exclude='./apps/studio/.next/cache' -C $payload.FullName .
    $hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    Set-Content -LiteralPath "$archive.sha256" -Value "$hash  $name" -Encoding ascii
} finally {
    $resolvedStage = (Resolve-Path -LiteralPath $stagePath).Path
    if ($resolvedStage -eq $stagePath) {
        Remove-Item -LiteralPath $resolvedStage -Recurse -Force
    }
}
