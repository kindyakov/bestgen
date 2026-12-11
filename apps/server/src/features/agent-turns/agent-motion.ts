import { lstat, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { parseEditableTimeline } from "@bestgen/hyperframes/editing";
import { errorKind, logger } from "@bestgen/logging";
import { motionCatalog } from "../compositions/motion/catalog";
import { applyCompositionMotion } from "../compositions/motion/source";
import { motionChange } from "../compositions/motion/types";
import { projectPath, writeProjectFile } from "../projects/project-files";

const log = logger("agent-motion");
const requestFile = /^([a-f0-9-]{36})\.request\.json$/;
const script = `
import { randomUUID } from "node:crypto";
import { rename, rm } from "node:fs/promises";
const [action, kind, scene, entry, transition, timing, easing] = Bun.argv.slice(2);
const duration = kind === "transition" ? timing : transition;
const effect = kind === "transition" ? transition : entry;
const payload = action === "list" ? { action } : {
  action, kind, scene, effect: effect === "none" ? null : effect,
  ...(kind === "transition" && { from: entry }),
  ...(duration && { duration: Number(duration) }),
  easing: kind === "transition" ? easing : timing,
};
const id = randomUUID();
const request = new URL(id + ".request.json", import.meta.url);
const pending = new URL(id + ".tmp", import.meta.url);
const response = new URL(id + ".response.json", import.meta.url);
try {
  await Bun.write(pending, JSON.stringify(payload));
  await rename(pending, request);
  const deadline = Date.now() + 15000;
  while (!(await Bun.file(response).exists())) {
    if (!(await Bun.file(import.meta.path).exists()) || Date.now() >= deadline)
      throw new Error("Bestgen не вернул ответ на запрос анимации.");
    await Bun.sleep(125);
  }
  const result = await Bun.file(response).json();
  console.log(JSON.stringify(result, null, 2));
  if (result.error) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await Promise.all([request, pending, response].map((path) => rm(path, { force: true }).catch(() => undefined)));
}
`;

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

  async function execute(file: string) {
    const requestInfo = await lstat(file);
    if (!requestInfo.isFile() || requestInfo.size > 4096)
      throw new Error("Некорректная команда анимации.");
    const input = JSON.parse(await readFile(file, "utf8")) as { action?: string } | null;
    const index = projectPath(workspace, "index.html");
    const info = await lstat(index);
    if (!info.isFile()) throw new Error("В рабочей папке нет обычного index.html.");
    const source = await readFile(index, "utf8");
    if (input?.action === "list") {
      return {
        effects: motionCatalog.filter(({ kind }) => !sceneId || kind === "preset"),
        scenes: parseEditableTimeline(source).elements.filter(
          (clip) => clip.type === "scene" && (!sceneId || clip.id === sceneId),
        ),
      };
    }
    const change = motionChange.safeParse(input);
    if (input?.action !== "apply" || !change.success)
      throw new Error("Проверь параметры команды apply.");
    if (sceneId && (change.data.scene !== sceneId || change.data.kind !== "preset"))
      throw new Error("Эта команда доступна только для анимации выбранной сцены.");
    const updated = applyCompositionMotion(source, change.data);
    if (
      controller.signal.aborted ||
      !(await writeProjectFile(workspace, "index.html", updated, source))
    )
      throw new Error("Композиция изменилась во время применения эффекта.");
    return { applied: change.data };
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
