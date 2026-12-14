import { randomUUID } from "node:crypto";
import type {
  CancelInteractiveRequest,
  InteractiveRequest,
  InteractiveSession,
} from "@bestgen/interactive-chat/message";
import type { ChatState } from "@bestgen/workerdeck/chat";
import type { SteerOutcome } from "@bestgen/workerdeck/steer";
import { errorKind, logger } from "@bestgen/logging";
import type { SaveChatMessages } from "../../history/chat-storage";
import { prepareInteractiveReply } from "./reply";
import { replyReceipt, withInteractiveDelivery } from "./reply-receipt";

type PendingReply = {
  id: string;
  request: InteractiveRequest;
  attempt?: Promise<void>;
};
type LiveTurn = {
  id: string;
  session: InteractiveSession;
  steer?: (id: string, text: string) => Promise<SteerOutcome>;
};
const queues = new WeakMap<ChatState, PendingReply[]>();
const canceled = new WeakMap<ChatState, Set<string>>();
const liveTurns = new WeakMap<ChatState, LiveTurn>();
const log = logger("interactive-delivery");

function remove(chat: ChatState, pending: PendingReply) {
  const queue = queues.get(chat);
  const index = queue?.indexOf(pending) ?? -1;
  if (index >= 0) queue?.splice(index, 1);
}

export async function enqueueInteractiveReply(
  chat: ChatState,
  request: InteractiveRequest,
  save: SaveChatMessages,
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
  if (queues.get(chat)?.some((pending) => pending.request.messageId === request.messageId))
    throw new Error("Поручение для этой карточки уже принято.");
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
  const receipt = replyReceipt(save, reply, pending.id);
  const queued = Promise.withResolvers<void>();
  const steer = queue.length === 1 ? turn?.steer : undefined;
  pending.attempt = (async () => {
    try {
      await receipt.show("queued");
    } catch (error) {
      remove(chat, pending);
      queued.reject(error);
      return;
    }
    if (!turn || !steer || liveTurns.get(chat) !== turn) {
      queued.resolve();
      return;
    }
    try {
      await receipt.show("sending");
    } catch (error) {
      queued.resolve();
      log.warn({ errorType: errorKind(error) }, "steer.intent_failed");
      return;
    }
    queued.resolve();
    if (liveTurns.get(chat) !== turn) {
      await receipt.show("queued");
      return;
    }
    const outcome = await steer(pending.id, reply.agentText);
    if (outcome === "unavailable") {
      await receipt.show("queued").catch((error: unknown) => {
        remove(chat, pending);
        throw error;
      });
      return;
    }
    try {
      if (outcome === "unknown") await receipt.show("unknown");
      else await receipt.accept(turn.id, turn.session);
    } finally {
      remove(chat, pending);
    }
  })()
    .catch((error: unknown) => {
      log.warn({ errorType: errorKind(error) }, "steer.outcome_failed");
    })
    .finally(() => {
      pending.attempt = undefined;
    });
  await queued.promise;
}

export function startInteractiveSteering(chat: ChatState, turn: LiveTurn) {
  liveTurns.set(chat, turn);
}

export async function finishInteractiveSteering(chat: ChatState) {
  liveTurns.delete(chat);
  await Promise.all((queues.get(chat) ?? []).map(({ attempt }) => attempt));
}

export async function cancelInteractiveReply(
  chat: ChatState,
  request: CancelInteractiveRequest,
  save: SaveChatMessages,
) {
  const pending = queues
    .get(chat)
    ?.find(
      ({ id, request: original }) =>
        id === request.deliveryId && original.messageId === request.messageId,
    );
  if (!pending || pending.attempt) throw new Error("Поручение уже вышло из очереди.");
  const clear = save((messages) => {
    const index = messages.findIndex(({ id }) => id === request.messageId);
    const entry = messages[index];
    if (!entry || !("role" in entry) || entry.interactive?.delivery?.id !== pending.id)
      throw new Error("Поручение уже вышло из очереди.");
    return { replace: { index, entry: withInteractiveDelivery(entry, undefined) } };
  });
  pending.attempt = clear;
  await clear.finally(() => {
    pending.attempt = undefined;
  });
  remove(chat, pending);
  const ids = canceled.get(chat) ?? new Set<string>();
  ids.add(pending.id);
  canceled.set(chat, ids);
}

export function hasCanceledInteractiveReply(chat: ChatState, id: string) {
  return canceled.get(chat)?.has(id) ?? false;
}

export async function deliverNextInteractiveReply(
  chat: ChatState,
  save: SaveChatMessages,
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
      await save((messages) => {
        const index = messages.findIndex((entry) => entry.id === request.messageId);
        const entry = messages[index];
        if (!entry || !("role" in entry) || entry.interactive?.delivery?.id !== id) return;
        const text =
          error instanceof Error ? error.message : "Не удалось отправить поручение из очереди.";
        return {
          replace: { index, entry: withInteractiveDelivery(entry, { id, status: "failed", text }) },
        };
      });
    } finally {
      remove(chat, pending);
    }
  })();
  await pending.attempt;
  if (!chat.running && queues.get(chat)?.length)
    await deliverNextInteractiveReply(chat, save, send);
}
