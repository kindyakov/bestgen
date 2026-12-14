import type { ChatState } from "@bestgen/workerdeck/chat";
import { trackChangedMessages } from "../history/chat-history";

export async function closeInteractiveCard(
  chat: ChatState,
  index: number,
  save: () => Promise<void>,
) {
  const entry = chat.messages[index];
  if (!entry || !("role" in entry) || !entry.interactive)
    throw new Error("Интерактивное сообщение отсутствует в этом чате.");
  const { interactive } = entry;
  if (interactive.closed) return;
  if (interactive.response) throw new Error("Ответ на это сообщение уже отправлен.");
  if (interactive.delivery?.status === "queued" || interactive.delivery?.status === "sending")
    throw new Error("Завершите или отмените поручение перед закрытием карточки.");
  const closed = {
    ...entry,
    interactive: {
      ...interactive,
      delivery: interactive.delivery?.status === "unknown" ? interactive.delivery : undefined,
      closed: true,
    },
  };
  chat.messages[index] = closed;
  try {
    await save();
  } catch (error) {
    if (chat.messages[index] === closed) {
      chat.messages[index] = entry;
      trackChangedMessages(chat, [index]);
    }
    throw error;
  }
  trackChangedMessages(chat, [index]);
}
