import { applyStyleAction, components } from "@bestgen/interactive-chat/catalog";
import {
  choiceReplyText,
  styleDocument,
  surfaceComponents,
  type InteractiveRequest,
} from "@bestgen/interactive-chat/message";
import type { ChatMessage, ChatState } from "@bestgen/workerdeck/chat";
import type { resolveInteractiveMaterial } from "./materials";

export function prepareInteractiveReply(
  chat: ChatState,
  request: InteractiveRequest,
  asset?: Awaited<ReturnType<typeof resolveInteractiveMaterial>>,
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
  const applying = request.action === applyStyleAction;
  const apply = nodes.find(({ component }) => component === "ApplyStyle");
  const buttons = nodes
    .filter(({ component }) => component === "Button")
    .map(({ id: _id, component: _component, ...props }) => components.Button.schema.parse(props));
  const button = buttons.find(({ action }) => action.event.name === request.action);
  if (applying ? !apply : !button) throw new Error("Неизвестное действие карточки.");
  const group = nodes.find(({ component }) => component === "RadioGroup");
  const { options } = components.RadioGroup.schema
    .pick({ options: true })
    .parse({ options: group?.options });
  const { values } = request;
  const choice = options.find(({ value }) => value === values.choice);
  const final = applying || button?.final !== false;
  if (!choice && (final || values.choice))
    throw new Error("Выберите актуальный вариант карточки заново.");
  const event = (button ?? buttons[0])?.action.event;
  if (
    !event ||
    Boolean(event.context.color) !== Boolean(values.color) ||
    (values.asset && !event.context.asset)
  )
    throw new Error("Настройки ответа не соответствуют карточке.");

  let document: string | undefined;
  let text: string;
  if (applying && apply && choice) {
    const { styles } = components.ApplyStyle.schema
      .pick({ styles: true })
      .parse({ styles: apply.styles });
    const style = Object.hasOwn(styles, values.choice) ? styles[values.choice] : undefined;
    if (!style) throw new Error("У этой концепции нет стиля для применения.");
    document = styleDocument(choice.label, style, values, asset?.path);
    text = styleDocument(choice.label, style, values, asset?.label);
  } else {
    text = choiceReplyText(event.userMessage, choice?.label, values, asset?.label);
  }
  if (request.shownText !== undefined && request.shownText !== text)
    throw new Error("Поручение изменилось. Проверьте текст карточки перед отправкой.");

  const entry: ChatMessage | undefined =
    final || interactive.delivery
      ? {
          ...original,
          interactive: {
            ...interactive,
            delivery: undefined,
            ...(final && { response: values, responseAssetLabel: asset?.label }),
            ...(applying && { responseAction: applyStyleAction }),
          },
        }
      : undefined;
  return {
    entry,
    index,
    session: interactive.session,
    text,
    document,
    agentText: `${text}\n\nКарточка A2UI: ${interactive.surfaceId}`,
  };
}
