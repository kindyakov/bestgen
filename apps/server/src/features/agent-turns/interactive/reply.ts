import { components } from "@bestgen/interactive-chat/catalog";
import { choiceReplyText, surfaceComponents } from "@bestgen/interactive-chat/message";
import type { InteractiveMessage, InteractiveRequest } from "@bestgen/interactive-chat/message";
import type { ChatMessage, ChatState } from "@bestgen/workerdeck/chat";

export function prepareInteractiveReply(
  chat: ChatState,
  request: InteractiveRequest,
  deliveryId?: string,
) {
  const index = chat.messages.findIndex(({ id }) => id === request.messageId);
  const original = chat.messages[index];
  if (!original || !("role" in original) || original.role !== "agent" || !original.interactive)
    throw new Error("Интерактивное сообщение отсутствует в этом чате.");
  const { interactive } = original;
  if (interactive.closed) throw new Error("Интерактивное сообщение закрыто.");
  if (interactive.response) throw new Error("Ответ на это сообщение уже отправлен.");
  if (
    interactive.delivery &&
    interactive.delivery.status !== "failed" &&
    interactive.delivery.id !== deliveryId
  )
    throw new Error("Поручение для этой карточки уже принято.");

  const nodes = surfaceComponents(interactive.messages);
  const button = nodes
    .filter(({ component }) => component === "Button")
    .map(({ action, final }) =>
      components.Button.schema.pick({ action: true, final: true }).parse({ action, final }),
    )
    .find(({ action }) => action.event.name === request.action);
  if (!button) throw new Error("Неизвестное действие карточки.");
  const group = nodes.find(({ component }) => component === "RadioGroup");
  const { options } = components.RadioGroup.schema
    .pick({ options: true })
    .parse({ options: group?.options });
  const choice = options.find(({ value }) => value === request.values.choice);
  if (!choice && (button.final !== false || request.values.choice))
    throw new Error("Выберите актуальный вариант карточки заново.");
  const text = choiceReplyText(button.action.event.userMessage, choice?.label, request.values);
  if (request.shownText !== undefined && request.shownText !== text)
    throw new Error("Поручение изменилось. Проверьте текст карточки перед отправкой.");
  const entry: ChatMessage | undefined =
    button.final !== false || interactive.delivery
      ? {
          ...original,
          interactive: {
            ...interactive,
            delivery: undefined,
            ...(button.final !== false && { response: request.values }),
          },
        }
      : undefined;
  return {
    entry,
    index,
    session: interactive.session,
    text,
    agentText: `${text}\n\nКарточка A2UI: ${interactive.surfaceId}`,
    recoveredContext: recoveredContext(chat, original.turn, interactive, options),
  };
}

function recoveredContext(
  chat: ChatState,
  turn: string | undefined,
  card: InteractiveMessage,
  options: { label: string; value: string }[],
) {
  const author = chat.messages.find(
    (entry) => "role" in entry && entry.role === "author" && entry.turn === turn,
  );
  const request = author && "text" in author ? author.text.slice(0, 1000) : "";
  const heading = surfaceComponents(card.messages).find(
    (node) =>
      node.component === "Text" && node.variant === "heading" && typeof node.text === "string",
  );
  return [
    "Контекст восстановленной карточки A2UI",
    request && `Исходный запрос автора: ${request}`,
    typeof heading?.text === "string" && `Заголовок: ${heading.text.slice(0, 500)}`,
    `Предложения: ${options
      .map(({ label, value }) => `${label} (${value})`)
      .join(", ")
      .slice(0, 1000)}`,
  ]
    .filter(Boolean)
    .join("\n");
}
