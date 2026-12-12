import { childEnvironment } from "../../../../scripts/child-env";
import { errorKind, logger } from "@bestgen/logging";
import { join } from "node:path";

const log = logger("folder-dialog");
const script = `
$ErrorActionPreference = 'Stop'
try { Add-Type -AssemblyName System.Windows.Forms } catch { exit 3 }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;

public static class BestgenFolderWindow {
    delegate bool WindowVisitor(IntPtr window, IntPtr parameter);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowVisitor visit, IntPtr parameter);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int length);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr insertAfter, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);

    public static void Activate(uint processId) {
        Task.Run(async () => {
            for (int attempt = 0; attempt < 30; attempt++) {
                await Task.Delay(100);
                if (Promote(processId)) return;
            }
        });
    }

    static bool Promote(uint processId) {
        bool promoted = false;
        EnumWindows((window, unused) => {
            uint process;
            GetWindowThreadProcessId(window, out process);
            if (process != processId || !IsWindowVisible(window)) return true;
            var name = new StringBuilder(32);
            GetClassName(window, name, name.Capacity);
            if (name.ToString() != "#32770") return true;
            const uint KeepSizeAndPosition = 0x0003;
            promoted = SetWindowPos(window, new IntPtr(-1), 0, 0, 0, 0, KeepSizeAndPosition);
            SetForegroundWindow(window);
            return false;
        }, IntPtr.Zero);
        return promoted;
    }
}
'@
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[System.Windows.Forms.Application]::EnableVisualStyles()
$picker = [System.Windows.Forms.FolderBrowserDialog]::new()
$picker.Description = 'Bestgen — выберите папку проекта'
$picker.ShowNewFolderButton = $true
if ($picker.PSObject.Properties['UseDescriptionForTitle']) { $picker.UseDescriptionForTitle = $true }
$owner = [System.Windows.Forms.Form]::new()
$owner.Text = 'Bestgen — выбор папки'
$owner.ShowInTaskbar = $true
$owner.TopMost = $true
$owner.StartPosition = 'CenterScreen'
$owner.ClientSize = [System.Drawing.Size]::new(280, 0)
try {
    $owner.Show()
    $owner.Activate()
    [BestgenFolderWindow]::Activate([uint32]$PID)
    if ($picker.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
        [Console]::WriteLine($picker.SelectedPath)
    }
} finally {
    $picker.Dispose()
    $owner.Dispose()
}
`;

let active = false;

export class FolderDialogError extends Error {
  constructor(
    readonly status: 409 | 500 | 501,
    message: string,
  ) {
    super(message);
  }
}

export async function chooseFolder(signal: AbortSignal) {
  if (signal.aborted) return null;
  if (process.platform !== "win32") {
    throw new FolderDialogError(
      501,
      "Системный выбор папки доступен в Windows. Можно ввести путь вручную.",
    );
  }
  if (active) throw new FolderDialogError(409, "Диалог выбора папки уже открыт.");

  const systemPowerShell = join(
    process.env.SystemRoot ?? "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  const modernPowerShell = Bun.which("pwsh");
  const args = [
    "-NoProfile",
    "-STA",
    "-NonInteractive",
    "-WindowStyle",
    "Hidden",
    "-EncodedCommand",
    Buffer.from(script, "utf16le").toString("base64"),
  ];
  active = true;
  try {
    async function run(shell: string) {
      const child = Bun.spawn([shell, ...args], {
        env: childEnvironment(),
        timeout: 300_000,
        signal,
        stdin: "ignore",
        stdout: "pipe",
        stderr: "ignore",
        windowsHide: true,
      });
      const [code, output] = await Promise.all([child.exited, new Response(child.stdout).text()]);
      return { code, output };
    }
    let result = await run(modernPowerShell ?? systemPowerShell);
    if (signal.aborted) return null;
    if (modernPowerShell && result.code === 3) result = await run(systemPowerShell);
    if (signal.aborted) return null;
    if (result.code === 0) return result.output.trim() || null;
    log.warn({ exitCode: result.code, aborted: signal.aborted }, "dialog.process_failed");
  } catch (error) {
    if (signal.aborted) return null;
    log.warn({ errorType: errorKind(error), aborted: signal.aborted }, "dialog.process_failed");
  } finally {
    active = false;
  }
  throw new FolderDialogError(
    500,
    "Не удалось завершить выбор папки Windows. Повторите попытку или введите путь вручную.",
  );
}
