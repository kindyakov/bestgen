#Requires -Version 7.4
. "$PSScriptRoot/preview.ps1"
. "$PSScriptRoot/release-notes.ps1"

function Assert-Equal($Actual, $Expected) {
    if ($Actual -cne $Expected) { throw "Expected $Expected, received $Actual" }
}

$tags = @('v0.1.0-preview.8','v0.1.0-preview.2','other') |
    ForEach-Object { @{name=$_; commit=@{sha='old'}} }
Assert-Equal (Get-PreviewTag $tags 'new') 'v0.1.0-preview.9'
Assert-Equal (Get-PreviewTag $tags 'old') 'v0.1.0-preview.8'
$tags += @{name='v0.1.0-preview.10';commit=@{sha='ten'}}
Assert-Equal (Get-PreviewTag $tags 'new') 'v0.1.0-preview.11'
$tags += @{name='v0.1.0';commit=@{sha='stable'}}
Assert-Equal (Get-PreviewTag $tags 'new') 'v0.2.0-preview.1'
$notes = Get-ReleaseNotes @('feat(ui): Панель','fix: Звук','perf!: Кадры','Инфраструктура')
Assert-Equal ($notes -join '|') '## Новое|- Панель||## Улучшения|- Кадры||## Исправления|- Звук||## Другие изменения|- Инфраструктура|'

# Exercise the orchestration without a token, a real merge or a tag.
$pull = @{
    base=@{ref='main';sha='base'}; head=@{ref='develop';sha='tested';repo=@{full_name='owner/repo'}}
    state='open'; draft=$false; merged=$false; merge_commit_sha='merged'
}
$calls = [Collections.Generic.List[string]]::new()
function gh {
    $request = $args -join ' '
    switch -Wildcard ($request) {
        'api repos/owner/repo/pulls/42' { $pull | ConvertTo-Json -Depth 6 }
        'api repos/owner/repo/commits/merged/pulls' { ConvertTo-Json -InputObject @($pull) -Depth 6 }
        'api -X PUT repos/owner/repo/pulls/42/merge -f merge_method=merge -f sha=tested' {
            if ($denyMerge) { return '{"merged":false}' }
            $calls.Add('merge')
            '{"merged":true,"sha":"merged"}'
        }
        'api repos/owner/repo/branches/main --jq .commit.sha' { 'merged' }
        'api --paginate *' { $catalog }
        'api -X POST repos/owner/repo/git/refs -f ref=refs/tags/v0.1.0-preview.9 -f sha=merged --silent' { $calls.Add('tag') }
        'api -X POST repos/owner/repo/actions/workflows/windows.yml/dispatches -f ref=v0.1.0-preview.9 -f inputs`[verified_run`]=123' { $calls.Add('dispatch') }
        default { throw "Unexpected request $request" }
    }
}

$env:GITHUB_EVENT_NAME = 'pull_request'
$env:GITHUB_RUN_ID = '123'
$env:GITHUB_REPOSITORY = 'owner/repo'
$env:GITHUB_EVENT_PATH = [IO.Path]::GetTempFileName()
try {
    @{number=42;pull_request=$pull} | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $env:GITHUB_EVENT_PATH
    $catalog = '{"name":"v0.1.0-preview.8","commit":{"sha":"old"}}'
    $pull.draft = $true
    Start-Preview
    $pull.draft = $false
    $pull.head.repo.full_name = 'fork/repo'
    Start-Preview
    $pull.head.repo.full_name = 'owner/repo'
    $pull.head.sha = 'changed'
    Start-Preview
    Assert-Equal $calls.Count 0
    $pull.head.sha = 'tested'
    $denyMerge = $true
    try {
        Start-Preview
        throw 'Expected merge rejection'
    } catch {
        Assert-Equal $_.Exception.Message 'GitHub refused to merge the tested commit.'
    }
    Assert-Equal $calls.Count 0
    $denyMerge = $false
    Start-Preview
    Assert-Equal ($calls -join ',') 'merge,tag,dispatch'
    $calls.Clear()
    $pull.merged = $true
    $catalog = '{"name":"v0.1.0-preview.9","commit":{"sha":"merged"}}'
    Start-Preview
    Assert-Equal ($calls -join ',') 'dispatch'
    $calls.Clear()
    $env:GITHUB_EVENT_NAME = 'push'
    $env:GITHUB_REF = 'refs/heads/main'
    $env:GITHUB_SHA = 'merged'
    $pull.merged_at = '2026-12-11T00:00:00Z'
    $pull.head.ref = 'feature'
    Start-Preview
    Assert-Equal $calls.Count 0
    $pull.head.ref = 'develop'
    Start-Preview
    Assert-Equal ($calls -join ',') 'dispatch'
} finally {
    Remove-Item -LiteralPath $env:GITHUB_EVENT_PATH
}
& {
    $env:GITHUB_EVENT_NAME = 'workflow_dispatch'
    $env:GITHUB_REF = 'refs/tags/v0.1.0-preview.9'
    $env:VERIFIED_RUN = '123'
    $tree = 'a' * 40
    $source = @{
        path='.github/workflows/windows.yml'; head_repository=@{full_name='owner/repo'}
        event='pull_request'; head_branch='develop'; head_sha='tested'
    }
    $desktop = @{name='desktop';conclusion='success'}
    $marker = @{name="verified-$tree";expired=$false}
    function git { if ("$args" -ne 'rev-parse HEAD^{tree}') { throw 'Unexpected Git command' }; $tree }
    function gh {
        switch ($args[1]) {
            'repos/owner/repo/actions/runs/123' { $source | ConvertTo-Json }
            'repos/owner/repo/git/commits/merged' {
                @{tree=@{sha=$tree};parents=@(@{sha='base'},@{sha='tested'})} | ConvertTo-Json -Depth 4
            }
            'repos/owner/repo/actions/runs/123/jobs' {
                if ($offline) { throw 'Simulated outage' }
                @{jobs=@(@{name='build';conclusion='success'},$desktop)} | ConvertTo-Json -Depth 4
            }
            'repos/owner/repo/actions/runs/123/artifacts' { @{artifacts=@($marker)} | ConvertTo-Json -Depth 4 }
            default { throw 'Unexpected API request' }
        }
    }
    Assert-Equal (Test-VerifiedPreview) $true
    $offline = $true
    Assert-Equal (Test-VerifiedPreview) $false
    $offline = $false
    $desktop.conclusion = 'cancelled'
    Assert-Equal (Test-VerifiedPreview) $false
    $desktop.conclusion = 'success'
    $env:VERIFIED_RUN = ''
    Assert-Equal (Test-VerifiedPreview) $false
    $env:VERIFIED_RUN = '123'
    $source.head_repository.full_name = 'fork/repo'
    Assert-Equal (Test-VerifiedPreview) $false
    $source.head_repository.full_name = 'owner/repo'
    $source.path = '.github/workflows/other.yml'
    Assert-Equal (Test-VerifiedPreview) $false
    $source.path = '.github/workflows/windows.yml'
    $desktop.conclusion = 'failure'
    Assert-Equal (Test-VerifiedPreview) $false
    $desktop.conclusion = 'success'
    $source.head_sha = 'another'
    Assert-Equal (Test-VerifiedPreview) $false
    $source.head_sha = 'merged'
    $source.head_branch = 'main'
    $source.event = 'push'
    Assert-Equal (Test-VerifiedPreview) $true
    $marker.expired = $true
    Assert-Equal (Test-VerifiedPreview) $false
    $marker.expired = $false
    $marker.name = 'verified-wrong-tree'
    Assert-Equal (Test-VerifiedPreview) $false
    $marker.name = "verified-$tree"
    $env:GITHUB_REF = 'refs/tags/v0.1.0'
    Assert-Equal (Test-VerifiedPreview) $false
}
& {
    . "$PSScriptRoot/wait-release-draft.ps1"
    $reads = [Collections.Generic.List[int]]::new()
    function Start-Sleep([int] $Seconds) { $reads.Add($Seconds) }
    function Get-Release {
        if ($reads.Count -ge $visibleAfter) { return @{ draft=$isDraft; id=42 } }
    }
    $isDraft = $true
    $visibleAfter = 2
    Assert-Equal (Wait-ReleaseDraft).id 42
    Assert-Equal ($reads -join ',') '2,4'
    $isDraft = $false
    try {
        Wait-ReleaseDraft
        throw 'Accepted a public release'
    } catch { Assert-Equal $_.Exception.Message 'Expected a draft, found a published release.' }
    $reads.Clear()
    $visibleAfter = 10
    try {
        Wait-ReleaseDraft
        throw 'Accepted a missing draft'
    } catch { Assert-Equal $_.Exception.Message 'The draft release did not appear within one minute. Retry the publish job.' }
    Assert-Equal ($reads -join ',') '2,4,8,16,30'
}
Write-Output 'Preview release checks passed with simulated GitHub responses.'
