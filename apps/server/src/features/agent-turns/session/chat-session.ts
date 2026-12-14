import type { InteractiveSession } from "@bestgen/interactive-chat/message";
import { agentWorkspace, workerDeck } from "@bestgen/workerdeck";
import type { ChatState as Chat, ChatContextUsage } from "@bestgen/workerdeck/chat";

export function contextReading(usage: Omit<ChatContextUsage, "model"> | undefined, model?: string) {
  if (!usage) return undefined;
  const { totalTokens, maxTokens } = usage;
  if (
    !Number.isSafeInteger(totalTokens) ||
    totalTokens < 0 ||
    !Number.isSafeInteger(maxTokens) ||
    maxTokens <= 0
  )
    return undefined;
  return { totalTokens, maxTokens, model };
}

export type Engine = "codex" | "claude";
type Client = Awaited<ReturnType<typeof workerDeck>>;

export function agentSession(
  sessions: Awaited<ReturnType<Client["listSessions"]>>,
  id: string,
  engine: Engine,
) {
  const workspace = agentWorkspace(id, engine).toLowerCase();
  return sessions.find(
    (session) => session.profile === engine && session.cwd.toLowerCase() === workspace,
  );
}

export function sameInteractiveSession(
  session: { id: string; conversation?: number } | undefined,
  expected: InteractiveSession,
) {
  return (
    session?.id === expected.sessionId && (session.conversation ?? 1) === expected.conversation
  );
}

// Only requests restored from disk have lost their in-process listener.
const recovering = new WeakMap<Chat, string>();

export async function reconcileTurn(chat: Chat, id: string, engine: Engine, restoredTurn?: string) {
  if (restoredTurn) recovering.set(chat, restoredTurn);
  const pending = recovering.get(chat);
  if (!pending) return chat;
  const outcome = await workerDeck()
    .then((client) => client.listSessions())
    .then(
      (sessions) => agentSession(sessions, id, engine)?.status,
      () => "unavailable" as const,
    );
  if (!recovering.has(chat)) return chat;
  if (
    outcome === "running" ||
    outcome === "starting" ||
    outcome === "awaiting_approval" ||
    outcome === "unavailable"
  ) {
    chat.running = true;
    chat.issue =
      outcome === "unavailable"
        ? "Проверяем состояние предыдущего запроса. Дождитесь подключения к WorkerDeck."
        : "Предыдущий запрос ещё выполняется в WorkerDeck. Дождитесь завершения и проверьте проект.";
  } else {
    recovering.delete(chat);
    chat.running = false;
    chat.issue =
      chat.undo === pending
        ? "Сервер перезапущен. Правка сохранена. Проверьте итог в проекте перед повторной отправкой."
        : "Сервер перезапущен. Итог последнего запроса неизвестен. Проверьте проект и историю перед повторной отправкой.";
  }
  return chat;
}
