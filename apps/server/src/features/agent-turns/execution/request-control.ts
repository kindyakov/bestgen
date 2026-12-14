import type { workerDeck } from "@bestgen/workerdeck";
import { resolveCodexQuestion } from "@bestgen/workerdeck/codex-interactions";
import type { ChatState as Chat, ChatQuestion } from "@bestgen/workerdeck/chat";

type Client = Awaited<ReturnType<typeof workerDeck>>;
type AgentHandle = ReturnType<Client["attach"]>;
type QuestionContext = {
  sessionId: string;
  client: Client;
  pending: Map<string, ChatQuestion>;
  answering: Set<string>;
  expiration?: ReturnType<typeof setTimeout>;
};
export const turnIdleMs = 12 * 60 * 1000;

type ActiveRequest = {
  handle: AgentHandle;
  questions?: QuestionContext;
  interrupted: boolean;
  stop?: () => void;
  local?: boolean;
};
const requests = new WeakMap<Chat, ActiveRequest>();

export function attachRequest(
  chat: Chat,
  handle: AgentHandle,
  questions?: QuestionContext,
  stop?: () => void,
) {
  const request: ActiveRequest = { handle, questions, stop, interrupted: false };
  requests.set(chat, request);
  return request;
}
export function releaseRequest(chat: Chat) {
  const request = requests.get(chat);
  requests.delete(chat);
  chat.canInterrupt = false;
  return request;
}

export function updateQuestion(chat: Chat, context: QuestionContext, resolvedId?: string) {
  if (resolvedId !== undefined) context.pending.delete(resolvedId);
  clearTimeout(context.expiration);
  context.expiration = undefined;
  chat.question = undefined;
  const now = Date.now();
  for (const question of context.pending.values()) {
    const expiresAt = question.expiresAt;
    if (expiresAt !== undefined && expiresAt <= now) {
      context.pending.delete(question.id);
      continue;
    }
    chat.question = question;
    if (expiresAt !== undefined) {
      context.expiration = setTimeout(
        () => updateQuestion(chat, context),
        Math.min(expiresAt - now, 2_147_483_647),
      );
    }
    break;
  }
}

export function decidePermission(chat: Chat | undefined, permission: string, allow: boolean) {
  const handle = chat && requests.get(chat)?.handle;
  if (!chat?.permission || chat.permission.id !== permission || !handle)
    throw new Error("Запрос разрешения уже завершён.");
  if (allow) handle.approve(permission);
  else handle.deny(permission, "Автор отклонил действие.");
}

export async function answerQuestion(
  chat: Chat | undefined,
  requestId: string,
  answers?: string[][],
) {
  const active = chat && requests.get(chat);
  const context = active?.questions;
  const expired = () => new Error("Запрос уточнения уже завершён.");
  if (!chat || !context || active.interrupted) throw expired();
  updateQuestion(chat, context);
  const request = chat.question;
  if (!request || request.id !== requestId) throw expired();
  if (context.answering.has(requestId)) throw new Error("Ответ уже отправляется.");
  context.answering.add(requestId);
  try {
    const resolved = await resolveCodexQuestion(
      context.client,
      context.sessionId,
      request,
      answers,
    );
    updateQuestion(chat, context, requestId);
    if (!resolved) throw expired();
  } finally {
    context.answering.delete(requestId);
  }
}

export function interruptChat(chat: Chat | undefined) {
  const active = chat && requests.get(chat);
  if (!chat?.canInterrupt || !active) throw new Error("Агент уже завершил выполнение.");
  active.interrupted = true;
  chat.canInterrupt = false;
  const { questions } = active;
  if (questions) {
    questions.pending.clear();
    updateQuestion(chat, questions);
  }
  active.stop?.();
  if (!active.local) active.handle.interrupt();
}
export function finishRemoteWork(chat: Chat) {
  const active = requests.get(chat);
  if (active) {
    active.local = true;
    active.questions = undefined;
  }
}
export function wasInterrupted(chat: Chat) {
  return requests.get(chat)?.interrupted ?? false;
}
