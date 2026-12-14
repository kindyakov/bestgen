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

type PendingWork = Pick<StoredChat, "pendingTurn" | "compaction">;
const pendingWork = new Map<string, PendingWork>();
const writes = new Map<string, Promise<void>>();

export function checkpointChat(id: string, engine: Engine, chat: ChatWithReceipts) {
  const pending = pendingWork.get(conversationDirectory(id, engine));
  return persistChat(id, engine, chat, { ...pending, durable: true });
}

export function persistChat(
  id: string,
  engine: Engine,
  chat: ChatWithReceipts,
  { pendingTurn, compaction, durable }: PendingWork & { durable?: boolean } = {},
) {
  const directory = conversationDirectory(id, engine);
  if (pendingTurn || compaction) pendingWork.set(directory, { pendingTurn, compaction });
  else pendingWork.delete(directory);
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
  const serialized = JSON.stringify(value);
  const write = async () => {
    if (!(await writeProjectFile(directory, "messages.json", serialized, undefined, durable)))
      throw new Error("История чата уже сохраняется.");
  };
  const pending = writes.get(directory);
  const current = (pending ? pending.then(write, write) : write()).finally(() => {
    if (writes.get(directory) === current) writes.delete(directory);
  });
  writes.set(directory, current);
  return current;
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
  if (stored.pendingTurn || stored.compaction)
    pendingWork.set(conversationDirectory(id, engine), {
      pendingTurn: stored.pendingTurn,
      compaction: stored.compaction,
    });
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
