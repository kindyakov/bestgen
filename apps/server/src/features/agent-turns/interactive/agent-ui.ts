import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { errorKind, logger } from "@bestgen/logging";
import type { InteractiveSession } from "@bestgen/interactive-chat/message";
import type { ChatState } from "@bestgen/workerdeck/chat";
import { writeProjectFile } from "../../projects/project-files";
import { captureInteractiveMedia } from "./media-snapshots";
import { trackAppendedMessages, trackChangedMessages } from "../history/chat-history";
import { compileSurface } from "./compile-surface";
import { uiAuthoringHelp, uiSkill } from "./authoring-help";
import { closeInteractiveCard } from "./close-card";
import { publishScript } from "./publish-script";
import { listInteractiveVoiceSamples } from "./voice-samples";
import { collectStoryboardScenes } from "./storyboard-scenes";

const log = logger("agent-ui");
const requestName = /^([a-f0-9-]{36})\.(request|close|samples|help)$/;

export async function startAgentUi(
  workspace: string,
  turn: string,
  session: InteractiveSession,
  chat: ChatState,
  historyDirectory: string,
  save: () => Promise<void>,
) {
  const directory = `.bestgen-ui-${turn}`;
  const folder = join(workspace, directory);
  const helper = `${directory}/publish.mjs`;
  const skill = `${directory}/SKILL.md`;
  await mkdir(folder);
  const cleanup = () =>
    rm(folder, { recursive: true, force: true }).catch((error: unknown) => {
      log.warn({ errorType: errorKind(error) }, "agent_ui.cleanup_failed");
    });
  try {
    if (
      !(await writeProjectFile(workspace, helper, publishScript)) ||
      !(await writeProjectFile(workspace, skill, uiSkill(helper)))
    )
      throw new Error("Не удалось подготовить команду публикации сообщений.");
  } catch (error) {
    await cleanup();
    throw error;
  }
  const controller = new AbortController();
  const seen = new Set<string>();

  async function publish(path: string, operation: string) {
    const file = await lstat(path);
    if (!file.isFile() || file.size > 65536)
      throw new Error("Нужен обычный файл A2UI не больше 64 КиБ.");
    const source = await readFile(path, "utf8");
    controller.signal.throwIfAborted();
    if (operation === "help") return { help: uiAuthoringHelp(source) };
    const entries = chat.messages.flatMap((entry, index) =>
      "role" in entry && entry.interactive ? [{ entry, index, card: entry.interactive }] : [],
    );
    const active = entries.filter(
      ({ card }) =>
        !card.closed &&
        !card.response &&
        card.session.sessionId === session.sessionId &&
        card.session.conversation === session.conversation,
    );
    if (operation === "close") {
      const target = active.find(({ card }) => card.surfaceId === source);
      if (!target) throw new Error("Эта поверхность недоступна для закрытия.");
      await closeInteractiveCard(chat, target.index, save);
      return { surfaceId: source };
    }
    const surface = compileSurface(
      source,
      active.map(({ card }) => card),
    );
    const target = active.find(({ card }) => card.surfaceId === surface.surfaceId);
    if (!target && entries.some(({ card }) => card.surfaceId === surface.surfaceId))
      throw new Error("Эта поверхность уже есть в чате и недоступна для обновления.");
    const scenes = await collectStoryboardScenes(workspace, surface.messages);
    const snapshots = await captureInteractiveMedia(
      workspace,
      historyDirectory,
      surface.messages,
      target?.card.snapshots,
    );
    controller.signal.throwIfAborted();
    if (target) {
      const current = chat.messages[target.index];
      if (
        !current ||
        !("role" in current) ||
        !current.interactive ||
        current.interactive.response ||
        current.interactive.closed
      )
        throw new Error("Эта поверхность уже недоступна для обновления.");
      const updated = {
        ...current,
        interactive: { ...current.interactive, ...surface, snapshots, scenes },
      };
      chat.messages[target.index] = updated;
      try {
        await save();
      } catch (error) {
        if (chat.messages[target.index] === updated) {
          chat.messages[target.index] = current;
          trackChangedMessages(chat, [target.index]);
        }
        throw error;
      }
      trackChangedMessages(chat, [target.index]);
      return { surfaceId: surface.surfaceId };
    }
    const previousLength = chat.messages.length;
    const entry = {
      id: randomUUID(),
      role: "agent" as const,
      text: "",
      turn,
      createdAt: Date.now(),
      interactive: {
        ...surface,
        session,
        ...(snapshots && { snapshots }),
        ...(scenes && { scenes }),
      },
    };
    chat.messages.push(entry);
    try {
      await save();
    } catch (error) {
      const index = chat.messages.findIndex(({ id }) => id === entry.id);
      if (index >= 0) chat.messages.splice(index, 1);
      throw error;
    }
    trackAppendedMessages(chat, previousLength);
    return { surfaceId: surface.surfaceId };
  }

  async function serve() {
    while (!controller.signal.aborted) {
      if (!(await lstat(folder)).isDirectory()) throw new Error("Папка команд A2UI изменена.");
      for (const name of await readdir(folder)) {
        if (controller.signal.aborted) break;
        const [, id, operation] = requestName.exec(name) ?? [];
        if (!id || !operation || seen.has(id)) continue;
        seen.add(id);
        const response =
          operation === "samples"
            ? listInteractiveVoiceSamples().then((samples) => ({ samples }))
            : publish(join(folder, name), operation);
        const result = await response.catch((error: unknown) => ({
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
    skill,
    cancel: () => controller.abort(new Error("Запрос остановлен.")),
    async close() {
      controller.abort();
      await task;
      await cleanup();
    },
  };
}
