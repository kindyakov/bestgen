import { errorKind, logger } from "@bestgen/logging";
import { tryLockProject } from "../../projects/project.service";
import {
  CompactionUnconfirmed,
  compactCodexContext,
  supportsCodexCompaction,
} from "@bestgen/workerdeck/codex-interactions";
import {
  attachRequest,
  wasInterrupted,
  releaseRequest,
  turnIdleMs,
} from "../execution/request-control";
import { trackAppendedMessages } from "../history/chat-history";
import { workerDeck } from "@bestgen/workerdeck";
import type { ChatState } from "@bestgen/workerdeck/chat";
import type { Engine } from "./chat-session";
import { agentSession, contextReading } from "./chat-session";
import {
  acceptedCompaction,
  beginCompaction,
  persistChat,
  unknownCompactionIssue,
} from "../history/chat-storage";

export function compactionTarget(
  engine: Engine,
  capabilities: Parameters<typeof supportsCodexCompaction>[0],
  session: ReturnType<typeof agentSession>,
) {
  if (engine !== "codex") return { issue: "Сжатие контекста доступно только для Codex." };
  if (!supportsCodexCompaction(capabilities))
    return { issue: "Текущий шлюз WorkerDeck не поддерживает сжатие контекста Codex." };
  if (!session?.sdkSessionId) return { issue: "В этом варианте ещё нет контекста Codex." };
  if (session.status !== "idle" && session.status !== "parked")
    return { issue: "Дождитесь завершения активного запроса." };
  return { session };
}

type Recovery = {
  action: { kind: "check-session"; sessionId: string } | { kind: "save-result" };
  confirming?: Promise<void>;
};

const recovering = new WeakMap<ChatState, Recovery>();

export function restoreCompaction(chat: ChatState, action: Recovery["action"]) {
  chat.running = true;
  recovering.set(chat, { action });
}

export async function reconcileCompaction(chat: ChatState, id: string, engine: Engine) {
  const pending = recovering.get(chat);
  if (!pending) return chat;
  if (!pending.confirming) {
    pending.confirming = confirm(chat, id, engine, pending.action).finally(() => {
      pending.confirming = undefined;
    });
  }
  await pending.confirming;
  return chat;
}

async function confirm(chat: ChatState, id: string, engine: Engine, action: Recovery["action"]) {
  const issue = action.kind === "check-session" ? unknownCompactionIssue : chat.issue;
  if (action.kind === "check-session") {
    const { sessionId } = action;
    const sessions = await workerDeck()
      .then((client) => client.listSessions())
      .catch(() => undefined);
    if (!sessions) {
      chat.issue = "Проверяем сжатие контекста Codex. Дождитесь подключения к WorkerDeck.";
      return;
    }
    const current = agentSession(sessions, id, engine);
    const busy = sessions.some(
      (session) =>
        (session.id === sessionId || session === current) &&
        (session.status === "starting" ||
          session.status === "running" ||
          session.status === "awaiting_approval"),
    );
    if (busy) {
      chat.issue = "Сжатие контекста Codex ещё выполняется в WorkerDeck.";
      return;
    }
  }
  try {
    await persistChat(
      id,
      engine,
      { ...chat, issue },
      { compaction: action.kind === "check-session" ? "unknown" : undefined, durable: true },
    );
  } catch {
    // Keep the durable marker and retry from the next chat request.
    return;
  }
  recovering.delete(chat);
  chat.issue = issue;
  chat.running = false;
}

type Client = Awaited<ReturnType<typeof workerDeck>>;
const log = logger("agent-turns");

export async function compactContext(
  chat: ChatState,
  id: string,
  engine: Engine,
  messageId: string,
  onComplete?: () => void,
) {
  if (acceptedCompaction(chat, messageId)) return chat;
  const unlock = tryLockProject(id);
  if (!unlock) throw new Error("Дождитесь завершения активного запроса.");
  let client: Client;
  let session: Awaited<ReturnType<Client["getSession"]>>;
  try {
    if (chat.messages.some((entry) => entry.id === messageId))
      throw new Error("Идентификатор сообщения уже использован для другого запроса.");
    if (chat.running) throw new Error("Дождитесь завершения активного запроса.");
    client = await workerDeck();
    const [{ profile }, sessions] = await Promise.all([
      client.getProfile(engine),
      client.listSessions(),
    ]);
    const target = compactionTarget(
      engine,
      profile.capabilities,
      agentSession(sessions, id, engine),
    );
    if (!target.session) throw new Error(target.issue);
    session = target.session;
    await beginCompaction(id, engine, chat, session.id, messageId);
  } catch (error) {
    unlock();
    throw error;
  }
  chat.running = true;
  chat.issue = undefined;
  void (async () => {
    let uncertain = false;
    try {
      await compactCodexContext(client, session, {
        timeoutMs: turnIdleMs,
        usage(usage) {
          chat.contextUsage = contextReading(usage, session.model);
        },
        attached(handle) {
          attachRequest(chat, handle);
          chat.canInterrupt = true;
        },
      });
      const previousLength = chat.messages.length;
      chat.messages.push({ id: messageId, role: "agent", text: "Контекст Codex сжат." });
      trackAppendedMessages(chat, previousLength);
    } catch (error) {
      uncertain = error instanceof CompactionUnconfirmed;
      chat.issue =
        !uncertain && wasInterrupted(chat)
          ? "Сжатие контекста остановлено."
          : error instanceof Error
            ? error.message
            : "Не удалось сжать контекст Codex.";
    } finally {
      releaseRequest(chat);
      if (uncertain) {
        restoreCompaction(chat, { kind: "check-session", sessionId: session.id });
      } else {
        try {
          await persistChat(id, engine, chat, { durable: true });
          chat.running = false;
        } catch (error) {
          restoreCompaction(chat, { kind: "save-result" });
          log.error({ projectId: id, engine, errorType: errorKind(error) }, "chat.persist_failed");
        }
      }
      unlock();
      onComplete?.();
    }
  })();
  return chat;
}
