import type { InteractiveDelivery, InteractiveSession } from "@bestgen/interactive-chat/message";
import type { ChatMessage } from "@bestgen/workerdeck/chat";
import type { SaveChatMessages } from "../../history/chat-storage";
import type { prepareInteractiveReply } from "./reply";

type Reply = ReturnType<typeof prepareInteractiveReply>;
export type InteractivePromptDelivery = {
  expectedSession: InteractiveSession | null;
  start(): Promise<void>;
  accept(session: InteractiveSession): Promise<void>;
  refused(): void;
};

export function withInteractiveDelivery(
  entry: ChatMessage,
  delivery: InteractiveDelivery | undefined,
): ChatMessage {
  return { ...entry, interactive: { ...entry.interactive!, delivery } };
}

export function replyReceipt(save: SaveChatMessages, reply: Reply, id: string) {
  const delivery = { id, text: reply.text };
  const changes = (update: (entry: ChatMessage) => ChatMessage, append?: ChatMessage) =>
    save((messages) => {
      const { index } = reply;
      const entry = messages[index];
      if (!entry || !("role" in entry) || !entry.interactive || entry.interactive.closed)
        throw new Error("Интерактивное сообщение закрыто.");
      return { replace: { index, entry: update(entry) }, append };
    });
  return {
    show(status: InteractiveDelivery["status"], text = delivery.text) {
      return changes((entry) => withInteractiveDelivery(entry, { ...delivery, status, text }));
    },
    accept(turn: string, session: InteractiveSession) {
      const response = reply.entry?.interactive;
      return changes(
        (entry) => {
          const interactive = entry.interactive!;
          const previous = interactive.session;
          const rebound =
            previous.sessionId !== session.sessionId ||
            previous.conversation !== session.conversation;
          return {
            ...entry,
            interactive: {
              ...interactive,
              ...(rebound && { originSession: interactive.originSession ?? previous }),
              session,
              delivery: undefined,
              ...(response?.response && {
                response: response.response,
                responseAssetLabel: response.responseAssetLabel,
              }),
            },
          };
        },
        { id, role: "author", turn, text: reply.text, createdAt: Date.now() },
      );
    },
  };
}

export function idleReplyDelivery(
  save: SaveChatMessages,
  reply: Reply,
  id: string,
  turn: string,
  expectedSession: InteractiveSession | null,
): InteractivePromptDelivery & { finish(issue?: string): Promise<void> } {
  const receipt = replyReceipt(save, reply, id);
  let outcome: "not-sent" | "uncertain" | "accepted" = "not-sent";
  return {
    expectedSession,
    async start() {
      await receipt.show("sending");
      outcome = "uncertain";
    },
    async accept(session) {
      await receipt.accept(turn, session);
      outcome = "accepted";
    },
    refused() {
      outcome = "not-sent";
    },
    async finish(issue) {
      if (outcome === "not-sent")
        await receipt.show("failed", issue ?? "Не удалось отправить поручение.");
      if (outcome === "uncertain") await receipt.show("unknown");
    },
  };
}
