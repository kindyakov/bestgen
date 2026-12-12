function Stop-TestStudio {
    param([Parameter(Mandatory)] $Process, [switch] $Force)

    # The window and worker can exit together while the test iterates its snapshot.
    try {
        if ($Process.HasExited) { return }
        if (!$Force -and $Process.CloseMainWindow() -and $Process.WaitForExit(15000)) { return }
        if (!$Process.HasExited) { $Process.Kill() }
    } catch {
        # A failed close/kill is harmless only if this exact process has exited.
        if (!$Process.HasExited) { throw }
        return
    }
    if (!$Process.WaitForExit(15000)) { throw "Test Studio process $($Process.Id) did not exit." }
}
