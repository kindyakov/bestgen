import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { errorKind, logger } from "@bestgen/logging";
import type { InteractiveSession } from "@bestgen/interactive-chat/message";
import type { ChatState } from "@bestgen/workerdeck/chat";
import { writeProjectFile } from "../../projects/project-files";
import { trackAppendedMessages } from "../history/chat-history";
import { captureInteractiveMedia } from "./media-snapshots";
import { compileSurface, interactiveHelp } from "./compile-surface";
import { publishScript } from "./publish-script";

const log = logger("agent-ui");
const requestName = /^([a-f0-9-]{36})\.request$/;

export async function startAgentUi(
  workspace: string,
  turn: string,
  session: InteractiveSession,
  chat: ChatState,
  historyDirectory: string,
) {
  const directory = `.bestgen-ui-${turn}`;
  const folder = join(workspace, directory);
  const helper = `${directory}/publish.mjs`;
  await mkdir(folder);
  const cleanup = () =>
    rm(folder, { recursive: true, force: true }).catch((error: unknown) => {
      log.warn({ errorType: errorKind(error) }, "agent_ui.cleanup_failed");
    });
  try {
    if (
      !(await writeProjectFile(workspace, helper, publishScript)) ||
      !(await writeProjectFile(workspace, `${directory}/SKILL.md`, interactiveHelp()))
    )
      throw new Error("Не удалось подготовить команду публикации сообщений.");
  } catch (error) {
    await cleanup();
    throw error;
  }
  const controller = new AbortController();
  let published = false;
  const seen = new Set<string>();

  async function publish(path: string) {
    if (published) throw new Error("В этом ходе уже опубликована карточка.");
    const file = await lstat(path);
    if (!file.isFile() || file.size > 65536)
      throw new Error("Нужен обычный файл A2UI не больше 64 КиБ.");
    const surface = compileSurface(await readFile(path, "utf8"));
    controller.signal.throwIfAborted();
    if (
      chat.messages.some(
        (entry) => "role" in entry && entry.interactive?.surfaceId === surface.surfaceId,
      )
    )
      throw new Error("Эта поверхность уже есть в чате. Выбери новый идентификатор.");
    const snapshots = await captureInteractiveMedia(workspace, historyDirectory, surface.messages);
    controller.signal.throwIfAborted();
    const previousLength = chat.messages.length;
    chat.messages.push({
      id: randomUUID(),
      role: "agent",
      text: "",
      turn,
      createdAt: Date.now(),
      interactive: { ...surface, session, ...(snapshots && { snapshots }) },
    });
    trackAppendedMessages(chat, previousLength);
    published = true;
    return { surfaceId: surface.surfaceId };
  }

  async function serve() {
    while (!controller.signal.aborted) {
      if (!(await lstat(folder)).isDirectory()) throw new Error("Папка команд A2UI изменена.");
      for (const name of await readdir(folder)) {
        if (controller.signal.aborted) break;
        const id = requestName.exec(name)?.[1];
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const result = await publish(join(folder, name)).catch((error: unknown) => ({
          error: error instanceof Error ? error.message : "Не удалось опубликовать карточку.",
        }));
        if (!controller.signal.aborted)
          await writeProjectFile(workspace, `${directory}/${id}.receipt`, JSON.stringify(result));
      }
      if (!controller.signal.aborted) await Bun.sleep(125);
    }
  }
  const task = serve().catch((error: unknown) => {
    log.warn({ errorType: errorKind(error) }, "agent_ui.bridge_failed");
  });
  return {
    helper,
    cancel: () => controller.abort(new Error("Запрос остановлен.")),
    async close() {
      controller.abort();
      await task;
      await cleanup();
    },
  };
}
