param(
    [Parameter(Mandatory)][string] $Version,
    [Parameter(Mandatory)][int] $ParentId,
    [Parameter(Mandatory)][string] $Executable
)

$ErrorActionPreference = 'Stop'
if ((Split-Path -Leaf $PSScriptRoot) -notlike 'bestgen-update-*' -or
    (Split-Path -Parent $PSScriptRoot) -ne [IO.Path]::GetTempPath().TrimEnd('\')) {
    throw 'Expected a private Bestgen update directory.'
}
$directory = Split-Path -Parent $Executable
$setup = Join-Path $PSScriptRoot 'Bestgen-update.exe'
$runtime = Join-Path $PSScriptRoot 'runtime.tar.gz'
$downloader = Join-Path $PSScriptRoot 'download-runtime.ps1'
$arguments = Join-Path $PSScriptRoot 'update-arguments.ps1'
$tag = "v$Version"
$restart = $false

function Get-ReleaseAsset([string] $Name, [string] $Path) {
    $asset = @($release.assets | Where-Object { $_.name -ceq $Name -and $_.state -eq 'uploaded' })
    if ($asset.Count -ne 1 -or $asset[0].digest -notmatch '^sha256:([a-f0-9]{64})$') {
        throw "Missing release digest for $Name."
    }
    $digest = $Matches[1]
    $url = "https://github.com/kindyakov/bestgen/releases/download/$tag/$Name"
    & $downloader -Url $url -Sha256 $digest -Archive $Path | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Download failed for $Name." }
    return $digest
}

function Install-Update {
    Add-Type -AssemblyName System.Windows.Forms
    [Windows.Forms.Application]::EnableVisualStyles()
    $window = [Windows.Forms.Form]::new()
    try {
        $window.Text = 'Обновление Bestgen'
        $window.StartPosition = 'CenterScreen'
        $window.FormBorderStyle = 'FixedDialog'
        $window.ControlBox = $false
        $window.AutoSize = $true
        $window.AutoSizeMode = 'GrowAndShrink'
        $window.Padding = 20
        $label = [Windows.Forms.Label]::new()
        $label.AutoSize = $true
        $label.Text = "Устанавливаем Bestgen $Version. Студия откроется автоматически."
        $label.Location = [Drawing.Point]::new(20, 20)
        $window.Controls.Add($label)
        $progress = [Windows.Forms.ProgressBar]::new()
        $progress.Style = 'Marquee'
        $progress.Location = [Drawing.Point]::new(20, $label.Bottom + 14)
        $progress.Width = $label.Width
        $window.Controls.Add($progress)
        $window.Show()
        $window.Refresh()

        $options = & $arguments $directory
        $installation = Start-Process -FilePath $setup -ArgumentList $options -WindowStyle Hidden -PassThru
        while (-not $installation.WaitForExit(100)) { [Windows.Forms.Application]::DoEvents() }
        if ($installation.ExitCode -ne 0) { throw 'Bestgen update failed.' }
    } finally {
        $window.Dispose()
    }
}

try {
    $parent = [Diagnostics.Process]::GetProcessById($ParentId)
    # Keep a handle to this exact instance across the download and restart click.
    $null = $parent.Handle
    $curl = Join-Path $env:SystemRoot 'System32/curl.exe'
    $metadata = & $curl --disable --fail --silent --show-error --max-time 20 --proto '=https' -- "https://api.github.com/repos/kindyakov/bestgen/releases/tags/$tag"
    if ($LASTEXITCODE -ne 0) { throw 'Could not load the release.' }
    $release = $metadata -join [Environment]::NewLine | ConvertFrom-Json
    if ($release.draft -ne $false -or $release.tag_name -cne $tag -or
        ($release.prerelease -and $Version -notmatch '^\d+\.\d+\.\d+-')) {
        throw 'Unexpected Bestgen release.'
    }
    $files = $release.assets | Where-Object { $_.name -in 'Bestgen-windows-x64-setup.exe', 'Bestgen-windows-x64-runtime.tar.gz' }
    $total = [long](($files | Measure-Object -Property size -Sum).Sum)
    if ($total -gt 0) { [Console]::WriteLine("BYTES $total") }
    $setupHash = Get-ReleaseAsset 'Bestgen-windows-x64-setup.exe' $setup
    # Keep the verified file read-locked while Studio waits for the restart click.
    $locked = [IO.File]::OpenRead($setup)
    try {
        $algorithm = [Security.Cryptography.SHA256]::Create()
        try {
            $actual = [BitConverter]::ToString($algorithm.ComputeHash($locked)).Replace('-', '')
            if ($actual -ne $setupHash) { throw 'The downloaded installer has changed.' }
        } finally {
            $algorithm.Dispose()
        }
        $null = Get-ReleaseAsset 'Bestgen-windows-x64-runtime.tar.gz' $runtime
        [Console]::WriteLine('READY')
        if ([Console]::ReadLine() -cne 'INSTALL') { return }
        $parent.WaitForExit()
        $restart = $true
        $env:BESTGEN_UPDATE_RUNTIME = $runtime
        Install-Update
    } finally {
        $locked.Dispose()
        Remove-Item Env:BESTGEN_UPDATE_RUNTIME -ErrorAction SilentlyContinue
    }
} catch {
    if ($restart) {
        Add-Type -AssemblyName System.Windows.Forms
        $null = [Windows.Forms.MessageBox]::Show("Не удалось установить обновление. Попробуйте ещё раз.", 'Bestgen')
    }
    [Console]::Error.WriteLine($_.Exception.Message)
} finally {
    if ($parent) { $parent.Dispose() }
    Remove-Item -LiteralPath $setup, $runtime, $downloader, $arguments, $PSCommandPath -Force -ErrorAction SilentlyContinue
    try { [IO.Directory]::Delete($PSScriptRoot) } catch { [Console]::Error.WriteLine($_.Exception.Message) }
    if ($restart) {
        try {
            Start-Process -FilePath $Executable -WorkingDirectory $directory
        } catch {
            Add-Type -AssemblyName System.Windows.Forms
            $null = [Windows.Forms.MessageBox]::Show("Не удалось открыть Bestgen. Запустите приложение из меню «Пуск».", 'Bestgen')
        }
    }
}
