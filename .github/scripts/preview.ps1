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

function Test-VerifiedPreview {
    if ($env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or
        $env:GITHUB_REF -cnotmatch '^refs/tags/v\d+\.\d+\.\d+-preview\.\d+$' -or
        $env:VERIFIED_RUN -notmatch '^[1-9][0-9]+$') { return $false }

    # The dispatch input is a lookup key, never permission to skip checks.
    $repo = $env:GITHUB_REPOSITORY
    $endpoint = "repos/$repo/actions/runs/$env:VERIFIED_RUN"
    try {
        $run = gh api $endpoint | ConvertFrom-Json
        if ($run.path -cne '.github/workflows/windows.yml' -or $run.head_repository.full_name -cne $repo) {
            return $false
        }
        $commit = gh api "repos/$repo/git/commits/$env:GITHUB_SHA" | ConvertFrom-Json
        $fromPull = $run.event -ceq 'pull_request' -and $run.head_branch -ceq 'develop' -and
            $commit.parents.Count -eq 2 -and $commit.parents[1].sha -ceq $run.head_sha
        $fromMain = $run.event -ceq 'push' -and $run.head_branch -ceq 'main' -and $run.head_sha -ceq $env:GITHUB_SHA
        if (!$fromPull -and !$fromMain) { return $false }

        # preview dispatches before its own run completes. Require both prerequisite jobs.
        $jobs = (gh api "$endpoint/jobs" | ConvertFrom-Json).jobs
        foreach ($name in 'build', 'desktop') {
            $job = @($jobs | Where-Object name -CEQ $name)
            if ($job.Count -ne 1 -or $job[0].conclusion -cne 'success') { return $false }
        }
        $tree = git rev-parse 'HEAD^{tree}'
        if ($tree -cnotmatch '^[0-9a-f]{40}$' -or $tree -cne $commit.tree.sha) { return $false }
        $artifacts = (gh api "$endpoint/artifacts" | ConvertFrom-Json).artifacts
        return [bool]($artifacts | Where-Object { !$_.expired -and $_.name -ceq "verified-$tree" })
    } catch {
        Write-Warning 'Could not confirm preview checks. Running full verification.'
        return $false
    }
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
    gh api -X POST "$api/actions/workflows/windows.yml/dispatches" -f "ref=$tag" -f "inputs[verified_run]=$env:GITHUB_RUN_ID"
    Write-Verbose "Dispatched Windows release $tag for $sha."
}

if ($MyInvocation.InvocationName -ne '.') { Start-Preview }
