import { applyStyleAction, components } from "@bestgen/interactive-chat/catalog";
import {
  choiceReplyText,
  styleDocument,
  surfaceComponents,
} from "@bestgen/interactive-chat/message";
import type { InteractiveRequest } from "@bestgen/interactive-chat/message";
import type { ChatMessage, ChatState } from "@bestgen/workerdeck/chat";
import { libraryMaterialCopy, resolveInteractiveMaterial } from "./materials";

export async function prepareInteractiveReply(
  chat: ChatState,
  request: InteractiveRequest,
  folder: string,
) {
  const index = chat.messages.findIndex(({ id }) => id === request.messageId);
  const original = chat.messages[index];
  if (!original || !("role" in original) || original.role !== "agent" || !original.interactive)
    throw new Error("Интерактивное сообщение отсутствует в этом чате.");
  const { interactive } = original;
  if (interactive.response) throw new Error("Ответ на это сообщение уже отправлен.");

  const nodes = surfaceComponents(interactive.messages);
  const button = nodes.find(({ component }) => component === "Button");
  const group = nodes.find(({ component }) => component === "RadioGroup");
  const event = components.Button.schema.pick({ action: true }).parse({ action: button?.action })
    .action.event;
  const applying = request.action === applyStyleAction;
  const apply = nodes.find(({ component }) => component === "ApplyStyle");
  if (applying ? !apply : request.action !== event.name)
    throw new Error("Неизвестное действие карточки.");
  const { options } = components.RadioGroup.schema
    .pick({ options: true })
    .parse({ options: group?.options });
  const choice = options.find(({ value }) => value === request.values.choice);
  if (!choice) throw new Error("Выберите один из вариантов карточки.");
  const { values } = request;
  if (
    Boolean(event.context.color) !== Boolean(values.color) ||
    (values.asset && !event.context.asset)
  )
    throw new Error("Настройки ответа не соответствуют карточке.");
  const styles = apply
    ? components.ApplyStyle.schema.pick({ styles: true }).parse({ styles: apply.styles }).styles
    : undefined;
  const style = styles && Object.hasOwn(styles, values.choice) ? styles[values.choice] : undefined;
  if (applying && !style) throw new Error("У этой концепции нет стиля для применения.");
  const asset = values.asset
    ? await resolveInteractiveMaterial(folder, values.asset, request.libraryFolder)
    : undefined;
  const entry: ChatMessage = {
    ...original,
    interactive: {
      ...interactive,
      response: values,
      ...(applying && { responseAction: applyStyleAction }),
      ...(asset && { responseAssetLabel: asset.label }),
    },
  };
  return {
    entry,
    index,
    session: interactive.session,
    text: choiceReplyText(event.userMessage, choice.label, values, asset?.label),
    document:
      applying && style ? styleDocument(choice.label, style, values, asset?.path) : undefined,
    material: applying && asset ? await libraryMaterialCopy(folder, asset) : undefined,
  };
}
