import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ChatState } from "@bestgen/workerdeck/chat";
import { stateDirectory } from "@bestgen/workerdeck";
import { writeProjectFile } from "../projects/project-files";
import { findExport } from "../exports/export.service";
import type { Engine } from "./chat.service";

type StoredChat = Pick<ChatState, "messages" | "undo" | "exportId" | "subagents"> & {
  pendingTurn?: string;
  failed?: boolean;
};

export function conversationDirectory(id: string, engine: Engine) {
  return join(stateDirectory, "chats", `${id}-${engine}`);
}

export async function persistChat(
  id: string,
  engine: Engine,
  chat: ChatState,
  pendingTurn?: string,
) {
  const { messages, undo, exportId, subagents } = chat;
  const value: StoredChat = {
    messages,
    undo,
    exportId,
    subagents,
    pendingTurn,
    failed: Boolean(chat.issue),
  };
  if (
    !(await writeProjectFile(
      conversationDirectory(id, engine),
      "messages.json",
      JSON.stringify(value),
    ))
  ) {
    throw new Error("История чата уже сохраняется.");
  }
}

export async function loadChat(
  id: string,
  engine: Engine,
  receipt: string | null | undefined,
): Promise<ChatState> {
  const serialized = await readFile(
    join(conversationDirectory(id, engine), "messages.json"),
    "utf8",
  ).catch((error) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  const stored: StoredChat = serialized ? JSON.parse(serialized) : { messages: [] };
  return {
    messages: stored.messages,
    subagents: stored.subagents?.map((agent) =>
      agent.status === "running" ? { ...agent, status: "unknown" as const } : agent,
    ),
    issue: stored.pendingTurn
      ? "Сервер перезапущен. Итог последнего запроса неизвестен. Проверьте проект и историю перед повторной отправкой."
      : stored.failed
        ? "Последний запрос завершился с ошибкой. Проверьте результат перед повторной отправкой."
        : undefined,
    undo: receipt === undefined ? stored.undo : (receipt ?? undefined),
    exportId: stored.exportId && findExport(stored.exportId) ? stored.exportId : undefined,
    running: false,
  };
}
