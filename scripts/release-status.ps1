#Requires -Version 7.4
param([Alias('-pr')][ValidateRange(1,2147483647)][int]$Pr)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (!$Pr) { throw 'Usage: bun run release:status --pr 31' }
$api = 'repos/kindyakov/bestgen'
function Get-WindowsRuns($Sha, $Event) {
    $query = "head_sha=$Sha&per_page=100"
    if ($Event) { $query += "&event=$Event" }
    (gh api "$api/actions/workflows/windows.yml/runs?$query" | ConvertFrom-Json).workflow_runs |
        Where-Object { $_.head_sha -eq $Sha } | Sort-Object run_number -Descending
}
function Show-Run($Run) {
    if (!$Run) { return }
    "Run #$($Run.run_number) attempt $($Run.run_attempt)  $($Run.conclusion ?? $Run.status)  $($Run.html_url)"
    $jobs = (gh api "$api/actions/runs/$($Run.id)/jobs" | ConvertFrom-Json).jobs
    foreach ($job in $jobs) {
        "  $($job.name)  $($job.conclusion ?? $job.status)"
        if ($job.conclusion -ne 'failure') { continue }
        "  Failed step  $(($job.steps | Where-Object conclusion -eq failure).name -join ', ')"
        try {
            $log = gh api "$api/actions/jobs/$($job.id)/logs" --allow-escape-sequences |
                ForEach-Object { $_ -replace '\x1b\[[0-9;]*m','' -replace '[\x00-\x1f\x7f-\x9f]','' }
            $tests = @($log | ForEach-Object {
                if ($_ -match '\(fail\) (.+?)(?: \[[\d.]+ms\])?\s*$') { $Matches[1] }
            } | Select-Object -Unique)
            if ($tests.Count) {
                "  Failed tests  $($tests.Count)"
                "  First failure  $($tests[0])"
                $log | Where-Object { $_ -match 'this test timed out after \d+ms' } |
                    Select-Object -First 1 | ForEach-Object { "  Timeout  $([regex]::Match($_,'\d+ms').Value)" }
            }
        } catch { '  Logs unavailable. Inspect the Actions run.' }
    }
}
$pull = gh api "$api/pulls/$Pr" | ConvertFrom-Json
"PR #$Pr  $(if ($pull.merged) {'merged'} else {$pull.state})  $($pull.head.ref) -> $($pull.base.ref)"
$checks = Get-WindowsRuns $pull.head.sha 'pull_request' | Where-Object {
    $_.head_branch -eq $pull.head.ref -and (!$_.pull_requests -or $_.pull_requests.number -contains $Pr)
} | Select-Object -First 1
if ($checks) { Show-Run $checks } else { 'PR checks not found.' }
if (!$pull.merged) { return }
$sha = $pull.merge_commit_sha
"Merge  $sha"
$runs = @(Get-WindowsRuns $sha '')
$main = $runs | Where-Object head_branch -eq main | Select-Object -First 1
Show-Run $main
$tags = @(gh api --paginate "$api/tags?per_page=100" --jq ".[] | select(.commit.sha == `"$sha`") | .name" |
    Where-Object { $_ -match '^v\d+\.\d+\.\d+(-preview\.\d+)?$' })
if (!$tags.Count) { 'No version tag for this merge.'; return }
foreach ($tag in $tags) {
    "Version  $tag"
    $release = $runs | Where-Object head_branch -eq $tag | Select-Object -First 1
    if (!$release) { 'Tag workflow not found.'; continue }
    Show-Run $release
    if ($release.conclusion -eq 'failure') { 'Recovery  Review the failed job before rerunning it in Actions.' }
    if ($release.conclusion -eq 'success') {
        gh api "$api/releases/tags/$tag" --jq 'if .draft then "Draft" else .html_url, (.assets[].name) end'
    }
}
