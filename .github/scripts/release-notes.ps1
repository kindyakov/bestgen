function Get-ReleaseSubjects([string] $Range) {
    $translations = Get-Content -Raw -LiteralPath "$PSScriptRoot/../release-notes.ru.json" | ConvertFrom-Json -AsHashtable
    git log --no-merges '--format=%H %s' $Range | ForEach-Object {
        $sha, $subject = $_ -split ' ', 2
        $translations[$sha] ?? $subject
    }
}

function Get-ReleaseNotes([string[]] $Subjects) {
    $groups = [ordered]@{
        'Новое' = @()
        'Улучшения' = @()
        'Исправления' = @()
        'Другие изменения' = @()
    }
    foreach ($subject in $Subjects) {
        $section = 'Другие изменения'
        if ($subject -match '^(\w+)(?:\([^)]+\))?!?:\s+(.+)$') {
            $subject = $Matches[2]
            $section = switch ($Matches[1]) {
                'feat' { 'Новое' }
                'fix' { 'Исправления' }
                'perf' { 'Улучшения' }
                'refactor' { 'Улучшения' }
                default { 'Другие изменения' }
            }
        }
        $groups[$section] += "- $subject"
    }
    foreach ($key in $groups.Keys) {
        if ($groups[$key]) {
            "## $key"
            $groups[$key]
            ''
        }
    }
}
