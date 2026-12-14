import { animationForm } from "@bestgen/interactive-chat/animation";
import { components } from "@bestgen/interactive-chat/catalog";
import { choiceReplyText, surfaceComponents } from "@bestgen/interactive-chat/message";
import type { InteractiveRequest } from "@bestgen/interactive-chat/message";
import type { ChatMessage, ChatState } from "@bestgen/workerdeck/chat";

export function prepareInteractiveReply(chat: ChatState, request: InteractiveRequest) {
  const index = chat.messages.findIndex(({ id }) => id === request.messageId);
  const original = chat.messages[index];
  if (!original || !("role" in original) || original.role !== "agent" || !original.interactive)
    throw new Error("Интерактивное сообщение отсутствует в этом чате.");
  const { interactive } = original;
  if (interactive.response) throw new Error("Ответ на это сообщение уже отправлен.");

  const nodes = surfaceComponents(interactive.messages);
  const button = nodes.find(({ component }) => component === "Button");
  const event = components.Button.schema.pick({ action: true }).parse({ action: button?.action })
    .action.event;
  if (request.action !== event.name) throw new Error("Неизвестное действие карточки.");
  const text = "duration" in event.context
    ? animationForm(interactive.messages)?.replyText(event.userMessage, request.values)
    : prepareChoice(nodes, event.userMessage, request.values);
  if (!text) throw new Error("Карточка анимации недоступна.");
  const entry: ChatMessage = {
    ...original,
    interactive: { ...interactive, response: request.values },
  };
  return {
    entry,
    index,
    session: interactive.session,
    text,
  };
}

function prepareChoice(nodes: ReturnType<typeof surfaceComponents>, instruction: string, values: InteractiveRequest["values"]) {
  const group = nodes.find(({ component }) => component === "RadioGroup");
  const { options } = components.RadioGroup.schema.pick({ options: true }).parse({ options: group?.options });
  const choice = "choice" in values && options.find(({ value }) => value === values.choice);
  if (!choice || !("choice" in values)) throw new Error("Выберите один из вариантов карточки.");
  return choiceReplyText(instruction, choice.label, values);
}
