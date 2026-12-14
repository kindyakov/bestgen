import type { SaveChatMessages } from "../../history/chat-storage";

export function closeInteractiveCard(index: number, save: SaveChatMessages) {
  return save((messages) => {
    const entry = messages[index];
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
    return { replace: { index, entry: closed } };
  });
}
