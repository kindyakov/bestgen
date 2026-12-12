function Wait-ReleaseDraft {
    # GitHub's release list can lag behind a successful draft creation.
    # Retry only the read so an in-flight draft is never created twice.
    foreach ($seconds in 0, 2, 4, 8, 16, 30) {
        if ($seconds) { Start-Sleep -Seconds $seconds }
        $candidate = Get-Release
        if (!$candidate) { continue }
        if (!$candidate.draft) { throw 'Expected a draft, found a published release.' }
        return $candidate
    }
    throw 'The draft release did not appear within one minute. Retry the publish job.'
}
