import { lstat, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { errorKind, logger } from "@bestgen/logging";
import { createCompositionCommands } from "./composition-commands";
import { script } from "./composition-command-script";
import { projectPath, writeProjectFile } from "../../projects/project-files";

const log = logger("agent-motion");
const requestFile = /^([a-f0-9-]{36})\.request\.json$/;
export async function startAgentMotion(workspace: string, turn: string, sceneId?: string) {
  const directory = `.bestgen-motion-${turn}`;
  const folder = join(workspace, directory);
  const helper = `${directory}/motion.mjs`;
  await mkdir(folder);
  const cleanup = () =>
    rm(folder, { recursive: true, force: true }).catch((error: unknown) => {
      log.warn({ errorType: errorKind(error) }, "agent_motion.cleanup_failed");
    });
  try {
    if (!(await writeProjectFile(workspace, helper, script)))
      throw new Error("Каталог анимации недоступен.");
  } catch (error) {
    await cleanup();
    throw error;
  }
  const controller = new AbortController();
  const seen = new Set<string>();
  const command = createCompositionCommands(sceneId);
  async function execute(file: string) {
    const requestInfo = await lstat(file);
    if (!requestInfo.isFile() || requestInfo.size > 4096)
      throw new Error("Некорректная команда Bestgen.");
    const input = JSON.parse(await readFile(file, "utf8")) as { action?: string } | null;
    const index = projectPath(workspace, "index.html");
    const info = await lstat(index);
    if (!info.isFile()) throw new Error("В рабочей папке нет обычного index.html.");
    const source = await readFile(index, "utf8");
    return command(input, source, save);
    async function save(updated: string) {
      if (
        controller.signal.aborted ||
        !(await writeProjectFile(workspace, "index.html", updated, source))
      )
        throw new Error("Композиция изменилась во время выполнения команды.");
    }
  }

  async function serve() {
    while (!controller.signal.aborted) {
      if (!(await lstat(folder)).isDirectory()) throw new Error("Папка команд анимации изменена.");
      for (const name of await readdir(folder)) {
        if (controller.signal.aborted) break;
        const id = requestFile.exec(name)?.[1];
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const result = await execute(join(folder, name)).catch((error: unknown) => ({
          error: error instanceof Error ? error.message : "Не удалось применить анимацию.",
        }));
        if (!controller.signal.aborted)
          await writeProjectFile(
            workspace,
            `${directory}/${id}.response.json`,
            JSON.stringify(result),
          ).catch((error: unknown) =>
            log.warn({ errorType: errorKind(error) }, "agent_motion.response_failed"),
          );
      }
      if (!controller.signal.aborted) await Bun.sleep(125);
    }
  }
  const task = serve().catch(async (error: unknown) => {
    log.warn({ errorType: errorKind(error) }, "agent_motion.bridge_failed");
    await cleanup();
  });
  return {
    helper,
    async close() {
      controller.abort();
      await task;
      await cleanup();
    },
  };
}
