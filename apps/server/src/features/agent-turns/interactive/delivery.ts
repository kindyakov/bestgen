import { randomUUID } from "node:crypto";
import type {
  CancelInteractiveRequest,
  InteractiveDelivery,
  InteractiveRequest,
  InteractiveSession,
} from "@bestgen/interactive-chat/message";
import type { ChatState } from "@bestgen/workerdeck/chat";
import type { SteerOutcome } from "@bestgen/workerdeck/steer";
import { trackAppendedMessages, trackChangedMessages } from "../history/chat-history";
import { prepareInteractiveReply } from "./reply";

type PendingReply = {
  id: string;
  request: InteractiveRequest;
  attempt?: Promise<void>;
};
type LiveTurn = {
  id: string;
  session: InteractiveSession;
  steer: (id: string, text: string) => Promise<SteerOutcome>;
};
const queues = new WeakMap<ChatState, PendingReply[]>();
const canceled = new WeakMap<ChatState, Set<string>>();
const liveTurns = new WeakMap<ChatState, LiveTurn>();

function showDelivery(chat: ChatState, messageId: string, delivery?: InteractiveDelivery) {
  const index = chat.messages.findIndex(({ id }) => id === messageId);
  const message = chat.messages[index];
  if (!message || !("role" in message) || !message.interactive) return;
  chat.messages[index] = { ...message, interactive: { ...message.interactive, delivery } };
  trackChangedMessages(chat, [index]);
}

function remove(chat: ChatState, pending: PendingReply) {
  const queue = queues.get(chat);
  const index = queue?.indexOf(pending) ?? -1;
  if (index >= 0) queue?.splice(index, 1);
}

export function enqueueInteractiveReply(
  chat: ChatState,
  request: InteractiveRequest,
  asset?: Parameters<typeof prepareInteractiveReply>[2],
) {
  if (
    request.submissionId &&
    (hasCanceledInteractiveReply(chat, request.submissionId) ||
      chat.messages.some(({ id }) => id === request.submissionId) ||
      queues.get(chat)?.some(({ id }) => id === request.submissionId))
  )
    throw new Error("Это поручение уже обработано.");
  const reply = prepareInteractiveReply(chat, request, asset);
  const turn = liveTurns.get(chat);
  if (
    turn &&
    (turn.session.sessionId !== reply.session.sessionId ||
      turn.session.conversation !== reply.session.conversation)
  )
    throw new Error("Контекст карточки изменился. Продолжите обсуждение текстом.");

  const pending: PendingReply = {
    id: request.submissionId ?? randomUUID(),
    request: { ...request, shownText: reply.text },
  };
  const queue = queues.get(chat) ?? [];
  queue.push(pending);
  queues.set(chat, queue);
  const base = { id: pending.id, text: reply.text };
  showDelivery(chat, request.messageId, { ...base, status: "queued" });
  if (!turn || queue.length > 1) return;
  showDelivery(chat, request.messageId, { ...base, status: "sending" });
  pending.attempt = (async () => {
    const outcome = await turn.steer(pending.id, reply.agentText);
    if (outcome === "unavailable") {
      showDelivery(chat, request.messageId, { ...base, status: "queued" });
      return;
    }
    remove(chat, pending);
    if (outcome === "unknown") {
      showDelivery(chat, request.messageId, { ...base, status: "unknown" });
      return;
    }
    const index = chat.messages.findIndex(({ id }) => id === request.messageId);
    const current = chat.messages[index];
    const response = reply.entry?.interactive;
    if (current && "role" in current && current.interactive) {
      chat.messages[index] = {
        ...current,
        interactive: {
          ...current.interactive,
          delivery: undefined,
          ...(response?.response && {
            response: response.response,
            responseAssetLabel: response.responseAssetLabel,
          }),
        },
      };
      trackChangedMessages(chat, [index]);
    }
    const previousLength = chat.messages.length;
    chat.messages.push({
      id: pending.id,
      role: "author",
      turn: turn.id,
      text: reply.text,
      createdAt: Date.now(),
    });
    trackAppendedMessages(chat, previousLength);
  })().finally(() => {
    pending.attempt = undefined;
  });
}

export function startInteractiveSteering(chat: ChatState, turn: LiveTurn) {
  liveTurns.set(chat, turn);
}

export async function finishInteractiveSteering(chat: ChatState) {
  liveTurns.delete(chat);
  await Promise.all((queues.get(chat) ?? []).map(({ attempt }) => attempt));
}

export function cancelInteractiveReply(chat: ChatState, request: CancelInteractiveRequest) {
  const pending = queues
    .get(chat)
    ?.find(
      ({ id, request: original }) =>
        id === request.deliveryId && original.messageId === request.messageId,
    );
  if (!pending || pending.attempt) throw new Error("Поручение уже вышло из очереди.");
  remove(chat, pending);
  const ids = canceled.get(chat) ?? new Set<string>();
  ids.add(pending.id);
  canceled.set(chat, ids);
  showDelivery(chat, request.messageId);
}

export function hasCanceledInteractiveReply(chat: ChatState, id: string) {
  return canceled.get(chat)?.has(id) ?? false;
}

export async function deliverNextInteractiveReply(
  chat: ChatState,
  send: (request: InteractiveRequest, deliveryId: string) => Promise<unknown>,
) {
  if (chat.running) return;
  const pending = queues.get(chat)?.[0];
  if (!pending || pending.attempt) return;
  const { id, request } = pending;
  pending.attempt = (async () => {
    try {
      await send(request, id);
    } catch (error) {
      showDelivery(chat, request.messageId, {
        id,
        status: "failed",
        text: error instanceof Error ? error.message : "Не удалось отправить поручение из очереди.",
      });
    } finally {
      remove(chat, pending);
    }
  })();
  await pending.attempt;
  if (!chat.running && queues.get(chat)?.length) await deliverNextInteractiveReply(chat, send);
}
