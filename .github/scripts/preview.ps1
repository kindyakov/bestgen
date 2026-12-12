#Requires -Version 7.4
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

function Get-PreviewTag($Tags, [string] $Sha) {
    $base = [version]'0.1.0'
    $number = 0
    foreach ($item in $Tags) {
        if ($item.name -cnotmatch '^v(\d+\.\d+\.\d+)(?:-preview\.(\d+))?$') { continue }
        if ($item.commit.sha -eq $Sha) {
            if (!$Matches[2]) { throw 'This commit already has a stable version.' }
            return $item.name
        }
        $version = [version]$Matches[1]
        if (!$Matches[2]) {
            $version = [version]::new($version.Major, $version.Minor + 1, 0)
        }
        if ($version -gt $base) {
            $base = $version
            $number = 0
        }
        if ($version -eq $base) { $number = [Math]::Max($number, [int]$Matches[2]) }
    }
    "v$base-preview.$($number + 1)"
}

function Test-ReleasePull($Pull, $Repo) {
    $Pull.base.ref -ceq 'main' -and $Pull.head.ref -ceq 'develop' -and
        $Pull.head.repo.full_name -ceq $Repo -and !$Pull.draft
}

function Start-Preview {
    $repo = $env:GITHUB_REPOSITORY
    $api = "repos/$repo"
    if ($env:GITHUB_EVENT_NAME -eq 'pull_request') {
        $event = Get-Content -Raw -LiteralPath $env:GITHUB_EVENT_PATH | ConvertFrom-Json
        $endpoint = "$api/pulls/$($event.number)"
        $pr = gh api $endpoint | ConvertFrom-Json
        if (!(Test-ReleasePull $pr $repo) -or $pr.head.sha -ne $event.pull_request.head.sha) { return }
        if (!$pr.merged) {
            if ($pr.state -ne 'open') { return }
            if ($pr.base.sha -ne $event.pull_request.base.sha) {
                throw 'main changed during CI. Update develop and run checks again.'
            }
            $result = gh api -X PUT "$endpoint/merge" -f merge_method=merge -f "sha=$($pr.head.sha)" | ConvertFrom-Json
            if (!$result.merged) { throw 'GitHub refused to merge the tested commit.' }
            $sha = $result.sha
        } else {
            $sha = $pr.merge_commit_sha
        }
    } elseif ($env:GITHUB_EVENT_NAME -eq 'push' -and $env:GITHUB_REF -eq 'refs/heads/main') {
        $sha = $env:GITHUB_SHA
        $pulls = gh api "$api/commits/$sha/pulls" | ConvertFrom-Json
        if (!($pulls | Where-Object {
            $_.merged_at -and $_.merge_commit_sha -eq $sha -and (Test-ReleasePull $_ $repo)
        })) { return }
    } else { return }

    if (!$sha -or (gh api "$api/branches/main" --jq .commit.sha) -ne $sha) {
        throw 'Refusing to release a superseded merge.'
    }
    $tags = gh api --paginate "$api/tags?per_page=100" --jq '.[] | {name,commit:{sha:.commit.sha}}' |
        ForEach-Object { ConvertFrom-Json -InputObject $_ }
    $tag = Get-PreviewTag $tags $sha
    if ($tag -notin $tags.name) {
        gh api -X POST "$api/git/refs" -f "ref=refs/tags/$tag" -f "sha=$sha" --silent
    }
    # Push events from GITHUB_TOKEN do not start a second workflow.
    gh api -X POST "$api/actions/workflows/windows.yml/dispatches" -f "ref=$tag"
    Write-Verbose "Dispatched Windows release $tag for $sha."
}

if ($MyInvocation.InvocationName -ne '.') { Start-Preview }
