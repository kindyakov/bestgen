import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ChatState } from "@bestgen/workerdeck/chat";
import { stateDirectory } from "@bestgen/workerdeck";
import { writeProjectFile } from "../../projects/project-files";
import { findExport } from "../../exports/export.service";
import type { Engine } from "../session/chat-session";

type Compaction = { sessionId: string } | "unknown";
// Keep receipts across state copies without publishing the request log in JSON responses.
const receipts = Symbol("compactionReceipts");
type ChatWithReceipts = ChatState & { [receipts]?: string[] };

export function acceptedCompaction(chat: ChatWithReceipts, messageId: string) {
  return chat[receipts]?.includes(messageId) ?? false;
}

export async function beginCompaction(
  id: string,
  engine: Engine,
  chat: ChatWithReceipts,
  sessionId: string,
  messageId: string,
) {
  const ids = [...(chat[receipts] ?? []), messageId];
  await persistChat(
    id,
    engine,
    { ...chat, issue: undefined, [receipts]: ids },
    {
      compaction: { sessionId },
      durable: true,
    },
  );
  chat[receipts] = ids;
}
export const unknownCompactionIssue =
  "Итог сжатия контекста Codex неизвестен. Сервер не получил подтверждение от WorkerDeck.";

type StoredChat = Pick<ChatState, "messages" | "undo" | "exportId" | "subagents"> & {
  pendingTurn?: string;
  compaction?: Compaction;
  compactionReceipts?: string[];
  failed?: boolean;
};

export function conversationDirectory(id: string, engine: Engine) {
  return join(stateDirectory, "chats", `${id}-${engine}`);
}

export async function persistChat(
  id: string,
  engine: Engine,
  chat: ChatWithReceipts,
  {
    pendingTurn,
    compaction,
    durable,
  }: {
    pendingTurn?: string;
    compaction?: Compaction;
    durable?: boolean;
  } = {},
) {
  const { messages, undo, exportId, subagents } = chat;
  const value: StoredChat = {
    messages,
    undo,
    exportId,
    subagents,
    pendingTurn,
    compaction,
    failed: Boolean(chat.issue),
    compactionReceipts: chat[receipts],
  };
  if (
    !(await writeProjectFile(
      conversationDirectory(id, engine),
      "messages.json",
      JSON.stringify(value),
      undefined,
      durable,
    ))
  ) {
    throw new Error("История чата уже сохраняется.");
  }
}

export async function loadChat(
  id: string,
  engine: Engine,
  receipt: string | null | undefined,
): Promise<ChatWithReceipts & { pendingTurn?: string; compaction?: Compaction }> {
  const serialized = await readFile(
    join(conversationDirectory(id, engine), "messages.json"),
    "utf8",
  ).catch((error) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  const stored: StoredChat = serialized ? JSON.parse(serialized) : { messages: [] };
  return {
    pendingTurn: stored.pendingTurn,
    compaction: stored.compaction,
    [receipts]: stored.compactionReceipts,
    messages: stored.messages.map((entry) => {
      if (!("role" in entry) || !entry.interactive?.delivery) return entry;
      const { delivery } = entry.interactive;
      if (delivery.status !== "queued" && delivery.status !== "sending") return entry;
      return {
        ...entry,
        interactive: {
          ...entry.interactive,
          delivery:
            delivery.status === "sending"
              ? { ...delivery, status: "unknown" }
              : {
                  ...delivery,
                  status: "failed",
                  text: "Bestgen перезапустился. Отправьте поручение снова, если оно ещё актуально.",
                },
        },
      };
    }),
    subagents: stored.subagents?.map((agent) =>
      agent.status === "running" ? { ...agent, status: "unknown" as const } : agent,
    ),
    issue:
      stored.compaction === "unknown"
        ? unknownCompactionIssue
        : stored.failed
          ? "Последний запрос завершился с ошибкой. Проверьте результат перед повторной отправкой."
          : undefined,
    undo: receipt === undefined ? stored.undo : (receipt ?? undefined),
    exportId: stored.exportId && findExport(stored.exportId) ? stored.exportId : undefined,
    running: false,
  };
}
