import { childEnvironment } from "../../../scripts/child-env";
import { statSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

type Engine = "codex" | "claude";
export const useInstalledAgents = process.env.BESTGEN_USE_INSTALLED_AGENTS === "1";
const labels = { codex: "Codex", claude: "Claude Code" };

function existingFile(path: string | undefined) {
  return path && statSync(path, { throwIfNoEntry: false })?.isFile() ? path : undefined;
}

export function installedAgent(engine: Engine) {
  const override =
    engine === "codex" ? process.env.BESTGEN_CODEX_PATH : process.env.BESTGEN_CLAUDE_PATH;
  if (override) return existingFile(resolve(override));
  if (process.platform !== "win32") return Bun.which(engine) ?? undefined;

  const executable = `${engine}.exe`;
  const onPath =
    Bun.which(executable) ?? existingFile(join(homedir(), ".local", "bin", executable));
  if (onPath) return onPath;

  const npmShim = Bun.which(`${engine}.cmd`);
  const npmPrefix = npmShim
    ? dirname(npmShim)
    : process.env.APPDATA && join(process.env.APPDATA, "npm");
  if (!npmPrefix) return undefined;
  if (engine === "claude") {
    return existingFile(join(npmPrefix, "node_modules/@anthropic-ai/claude-code/bin/claude.exe"));
  }
  try {
    const wrapper = join(npmPrefix, "node_modules/@openai/codex/package.json");
    const platform = createRequire(wrapper).resolve("@openai/codex-win32-x64/package.json");
    return existingFile(join(dirname(platform), "vendor/x86_64-pc-windows-msvc/bin/codex.exe"));
  } catch {
    return undefined;
  }
}

const checks = new Map<
  Engine,
  { executable: string; until: number; issue: Promise<string | undefined> }
>();

async function checkLogin(engine: Engine, executable: string) {
  const env = childEnvironment();
  try {
    const args = engine === "codex" ? ["login", "status"] : ["auth", "status", "--json"];
    const child = Bun.spawn([executable, ...args], {
      env,
      stdout: "pipe",
      stderr: "ignore",
      timeout: 5000,
      windowsHide: true,
    });
    const [exit, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()]);
    if (exit === 0 && (engine === "codex" || JSON.parse(stdout).loggedIn === true)) return;
  } catch {
    // A CLI can be present without being usable or signed in.
  }
  return `Войдите в ${labels[engine]} и проверьте, что CLI запускается.`;
}

export async function chatAgentIssue(engine: Engine) {
  if (!useInstalledAgents && engine === "codex") return undefined;
  const executable = useInstalledAgents ? installedAgent(engine) : "claude";
  if (!executable) return `Установите ${labels[engine]} и добавьте его CLI в PATH.`;
  const cached = checks.get(engine);
  if (cached?.executable === executable && cached.until > Date.now()) return cached.issue;
  const issue = checkLogin(engine, executable);
  checks.set(engine, { executable, until: Date.now() + 15_000, issue });
  return issue;
}
