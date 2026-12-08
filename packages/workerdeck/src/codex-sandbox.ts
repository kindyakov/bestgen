import { lstat, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { errorKind, logger } from "@bestgen/logging";

const log = logger("codex-sandbox");
const managedConfig = '# Managed by Bestgen\n[windows]\nsandbox = "mxc"\n';
let compatibility: Promise<boolean> | undefined;

async function canUseMxc(executable: string, workspace: string) {
  try {
    const env = { ...process.env };
    delete env.ROUTERAI_API_KEY;
    delete env.POLZA_API_KEY;
    const child = Bun.spawn(
      [
        executable,
        "-c",
        'windows.sandbox="mxc"',
        "sandbox",
        "--include-managed-config",
        "--permission-profile",
        ":workspace",
        "--",
        "cmd.exe",
        "/d",
        "/c",
        "echo BESTGEN_MXC_OK",
      ],
      { cwd: workspace, env, timeout: 10_000, stdout: "pipe", stderr: "ignore", windowsHide: true },
    );
    const [code, output] = await Promise.all([child.exited, new Response(child.stdout).text()]);
    const available = code === 0 && output.trim() === "BESTGEN_MXC_OK";
    log.info({ available, exitCode: code }, "mxc.probed");
    return available;
  } catch (error) {
    log.warn({ errorType: errorKind(error) }, "mxc.probe_failed");
    return false;
  }
}

function statIfExists(path: string) {
  return lstat(path).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
}

export async function configureWindowsCodexWorkspace(workspace: string, executable?: string) {
  if (process.platform !== "win32" || !executable) return;
  const useMxc = await (compatibility ??= canUseMxc(executable, workspace));
  const directory = join(workspace, ".codex");
  if (useMxc) await mkdir(directory, { recursive: true });
  const directoryInfo = await statIfExists(directory);
  if (!directoryInfo) return;
  if (!directoryInfo.isDirectory()) throw new Error("Папка настроек Codex находится вне проекта.");

  const config = join(directory, "config.toml");
  const existing = await statIfExists(config);
  if (!existing) {
    if (useMxc) await writeFile(config, managedConfig, { flag: "wx" });
    return;
  }
  if (!existing.isFile()) throw new Error("Настройки Codex должны быть обычным файлом.");
  if (!useMxc && (await readFile(config, "utf8")) === managedConfig) await unlink(config);
}
