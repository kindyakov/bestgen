import { animationForm } from "@bestgen/interactive-chat/animation";
import { components } from "@bestgen/interactive-chat/catalog";
import { choiceReplyText, surfaceComponents } from "@bestgen/interactive-chat/message";
import type { InteractiveRequest } from "@bestgen/interactive-chat/message";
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
  const { context, userMessage } = button.action.event;
  const text =
    "duration" in context
      ? animationForm(nodes)?.replyText(userMessage, request.values)
      : prepareChoice(nodes, userMessage, request.values, button.final !== false);
  if (!text) throw new Error("Карточка анимации недоступна.");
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
  };
}

function prepareChoice(
  nodes: ReturnType<typeof surfaceComponents>,
  instruction: string,
  values: InteractiveRequest["values"],
  final: boolean,
) {
  const group = nodes.find(({ component }) => component === "RadioGroup");
  const { options } = components.RadioGroup.schema
    .pick({ options: true })
    .parse({ options: group?.options });
  if (!("choice" in values)) throw new Error("Выберите актуальный вариант карточки заново.");
  const choice = options.find(({ value }) => value === values.choice);
  if (!choice && (final || values.choice))
    throw new Error("Выберите актуальный вариант карточки заново.");
  return choiceReplyText(instruction, choice?.label, values);
}
