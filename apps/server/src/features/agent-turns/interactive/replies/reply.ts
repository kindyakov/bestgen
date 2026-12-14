import { animationForm } from "@bestgen/interactive-chat/animation";
import {
  applyStyleAction,
  components,
  interactiveButtons,
  maxInteractiveReplyLength,
} from "@bestgen/interactive-chat/catalog";
import { reviewForm } from "@bestgen/interactive-chat/review";
import {
  choiceReplyText,
  styleDocument,
  surfaceComponents,
  type InteractiveMessage,
  type InteractiveRequest,
} from "@bestgen/interactive-chat/message";
import { voiceReplyText, voiceSamplesIn, voiceSnapshotKey } from "@bestgen/interactive-chat/voice";
import { storyboardReplyText } from "@bestgen/interactive-chat/storyboard";
import type { ChatMessage, ChatState } from "@bestgen/workerdeck/chat";
import type { resolveInteractiveMaterial } from "../media/materials";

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
  const buttons = interactiveButtons(nodes);
  const button = buttons.find(({ action }) => action.event.name === request.action);
  if (applying ? !apply : !button) throw new Error("Неизвестное действие карточки.");
  const event = (button ?? buttons[0])?.action.event;
  if (!event) throw new Error("Неизвестное действие карточки.");
  const { values } = request;
  const final = applying || button?.final !== false;
  const { text, document } =
    "approved" in event.context
      ? { text: reviewForm(nodes)?.replyText(event.userMessage, values), document: undefined }
      : "duration" in event.context
        ? { text: animationForm(nodes)?.replyText(event.userMessage, values), document: undefined }
        : "sceneId" in event.context
          ? {
              text: storyboardReplyText(event.userMessage, interactive.scenes ?? [], values),
              document: undefined,
            }
          : prepareChoice(
              nodes,
              event,
              values,
              final,
              applying,
              apply,
              asset,
              interactive.snapshots,
            );
  if (!text) throw new Error("Карточка анимации недоступна.");
  if (
    text.length + interactive.surfaceId.length + "\n\nКарточка A2UI: ".length >
    maxInteractiveReplyLength
  )
    throw new Error("Поручение для Codex слишком длинное.");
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
    original,
    index,
    session: interactive.session,
    text,
    document,
    agentText: `${text}\n\nКарточка A2UI: ${interactive.surfaceId}`,
    recoveredContext: recoveredContext(chat, original.turn, nodes),
  };
}

function recoveredContext(
  chat: ChatState,
  turn: string | undefined,
  nodes: ReturnType<typeof surfaceComponents>,
) {
  const author = chat.messages.find(
    (entry) => "role" in entry && entry.role === "author" && entry.turn === turn,
  );
  const request = author && "text" in author ? author.text.slice(0, 1000) : "";
  const heading = nodes.find(
    (node) =>
      node.component === "Text" && node.variant === "heading" && typeof node.text === "string",
  );
  const group = nodes.find(({ component }) => component === "RadioGroup");
  const choices = components.RadioGroup.schema
    .pick({ options: true })
    .safeParse({ options: group?.options });
  return [
    "Контекст восстановленной карточки A2UI",
    request && `Исходный запрос автора: ${request}`,
    typeof heading?.text === "string" && `Заголовок: ${heading.text.slice(0, 500)}`,
    choices.success &&
      `Предложения: ${choices.data.options
        .map(({ label, value }) => `${label} (${value})`)
        .join(", ")
        .slice(0, 1000)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function prepareChoice(
  nodes: ReturnType<typeof surfaceComponents>,
  event: ReturnType<typeof components.Button.schema.parse>["action"]["event"],
  values: InteractiveRequest["values"],
  final: boolean,
  applying: boolean,
  apply: ReturnType<typeof surfaceComponents>[number] | undefined,
  asset: Awaited<ReturnType<typeof resolveInteractiveMaterial>> | undefined,
  snapshots: InteractiveMessage["snapshots"],
) {
  if (!("choice" in values) || !("choice" in event.context))
    throw new Error("Настройки ответа не соответствуют карточке.");
  const group = nodes.find(({ component }) => component === "RadioGroup");
  const { options } = components.RadioGroup.schema
    .pick({ options: true })
    .parse({ options: group?.options });
  const choice = options.find(({ value }) => value === values.choice);
  if (!choice && (final || values.choice))
    throw new Error("Выберите актуальный вариант карточки заново.");
  if (
    Boolean(event.context.color) !== Boolean(values.color) ||
    (values.asset && !event.context.asset)
  )
    throw new Error("Настройки ответа не соответствуют карточке.");

  let document: string | undefined;
  let text: string;
  const voices = voiceSamplesIn(nodes);
  if (voices.length) {
    const voice = voices.find(({ sample }) => sample === values.choice);
    if (voice) {
      const snapshot = snapshots?.[voiceSnapshotKey(voice)];
      if (!snapshot || !("mediaId" in snapshot) || snapshot.kind !== "audio")
        throw new Error("Образец этого голоса недоступен. Выберите другой голос.");
    }
    text = voiceReplyText(event.userMessage, voice, values.comment);
  } else if (applying && apply && choice) {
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

  return { text, document };
}
