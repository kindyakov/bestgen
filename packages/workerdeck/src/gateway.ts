import { childEnvironment } from "@bestgen/child-env";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hostAuth, WorkerDeckClient } from "@workerdeck/client";
import { installedAgent, useInstalledAgents } from "./agent-cli";
import { configureWindowsCodexWorkspace } from "./codex-sandbox";

export { chatAgentIssue } from "./agent-cli";

export const stateDirectory = resolve(
  process.env.BESTGEN_STATE_DIR ?? join(process.env.LOCALAPPDATA ?? homedir(), "Bestgen"),
);
const runspaces = join(stateDirectory, "workspaces");
const gatewayDirectory = join(stateDirectory, "workerdeck");
const port = process.env.BESTGEN_WORKERDECK_PORT ?? "4312";
const baseUrl = `http://127.0.0.1:${port}/v1`;
const entry = fileURLToPath(import.meta.resolve("workerdeck"));
let connecting: Promise<WorkerDeckClient> | undefined;
const log = logger("workerdeck");

export function agentWorkspace(projectId: string, engine: "codex" | "claude") {
  return join(runspaces, `${projectId}-${engine}`);
}

export function codexBinary() {
  const installed = installedAgent("codex");
  if (installed || useInstalledAgents || process.env.BESTGEN_CODEX_PATH) return installed;
  if (process.platform !== "win32" || process.arch !== "x64") return undefined;
  try {
    const require = createRequire(entry);
    const codex = require.resolve("@openai/codex/package.json");
    const platform = require.resolve("@openai/codex-win32-x64/package.json", {
      paths: [dirname(codex)],
    });
    return join(dirname(platform), "vendor/x86_64-pc-windows-msvc/bin/codex.exe");
  } catch {
    return undefined;
  }
}

export async function prepareCodexWorkspace(workspace: string) {
  await configureWindowsCodexWorkspace(workspace, codexBinary());
}

async function connect() {
  await Promise.all([
    mkdir(runspaces, { recursive: true }),
    mkdir(gatewayDirectory, { recursive: true }),
  ]);
  const keyFile = join(gatewayDirectory, "bestgen-auth");
  await writeFile(keyFile, randomBytes(32).toString("hex"), { flag: "wx" }).catch((error) => {
    if (error.code !== "EEXIST") throw error;
  });
  const key = await readFile(keyFile, "utf8");
  const client = new WorkerDeckClient({ baseUrl, ...hostAuth({ baseUrl, key }) });
  try {
    await client.meta();
    return client;
  } catch {
    /* Start the project-local gateway below. */
  }
  const config = join(
    gatewayDirectory,
    useInstalledAgents ? "bestgen-desktop.config.mjs" : "bestgen.config.mjs",
  );
  const codexPathOverride = codexBinary();
  const pathToClaudeCodeExecutable = useInstalledAgents ? installedAgent("claude") : undefined;
  const claudeConfig = resolve(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"));
  const claudeProfile = (await stat(claudeConfig).catch(() => undefined))?.isDirectory()
    ? [
        {
          name: "claude",
          engine: "claude",
          configDir: claudeConfig,
          defaults: { permissionMode: "acceptEdits" },
        },
      ]
    : [];
  await writeFile(
    config,
    `export default {
    allowedCwdRoots: [${JSON.stringify(runspaces)}],
  ${useInstalledAgents ? "checkCredentials: false," : ""}
    profiles: [
      { name: 'codex', engine: 'codex', defaults: { permissionMode: 'acceptEdits' } },
      ...${JSON.stringify(claudeProfile)},
    ],
  buildRunnerConfig: (config) => ({
    ...config,
    codexPathOverride: ${JSON.stringify(codexPathOverride)},
    pathToClaudeCodeExecutable: ${JSON.stringify(pathToClaudeCodeExecutable)},
  }),
  };`,
  );
  const env = { ...childEnvironment(), WORKERDECK_AUTH_KEY: key };
  const gateway = Bun.spawn(
    [
      process.execPath,
      "--no-env-file",
      join(dirname(entry), "cli.mjs"),
      "--config",
      config,
      "--state-dir",
      gatewayDirectory,
      "--host",
      "127.0.0.1",
      "--port",
      port,
    ],
    {
      cwd: gatewayDirectory,
      stdout: "ignore",
      stderr: "ignore",
      env,
    },
  );
  log.info({ port: Number(port), childPid: gateway.pid }, "gateway.starting");
  void gateway.exited.then((exitCode) => {
    log.warn({ exitCode, signal: gateway.signalCode }, "gateway.exited");
  });
  gateway.unref();
  for (let attempt = 0; attempt < 60 && gateway.exitCode === null; attempt++) {
    await Bun.sleep(200);
    try {
      await client.meta();
      log.info({ port: Number(port), childPid: gateway.pid }, "gateway.ready");
      return client;
    } catch {
      /* Wait for the loopback listener. */
    }
  }
  log.error({ port: Number(port), exitCode: gateway.exitCode }, "gateway.unavailable");
  throw new Error("Не удалось запустить локальный шлюз WorkerDeck.");
}

export async function workerDeck() {
  connecting ??= connect().finally(() => {
    connecting = undefined;
  });
  return connecting;
}
import { logger } from "@bestgen/logging";
