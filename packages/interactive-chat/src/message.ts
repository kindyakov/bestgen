import type { AgentToRendererMessage } from "@a2ui/web_core/v1_0";

export function surfaceComponents(messages: AgentToRendererMessage[]) {
  return messages.flatMap((message) => {
    if ("createSurface" in message) return message.createSurface.components ?? [];
    if ("updateComponents" in message) return message.updateComponents.components;
    return [];
  });
}

export type InteractiveSession = { sessionId: string; conversation: number };

export type ChoiceValues = { choice: string; comment: string; color?: string; asset?: string };

export type InteractiveAsset = { value: string; label: string; source: "variant" | "library" };

export type InteractiveSnapshot =
  { mediaId: string; kind: "image" | "html" } | { unavailable: true };

export const interactiveMediaKey = (kind: "image" | "html", file: string) => `${kind}:${file}`;

export type InteractiveMessage = {
  surfaceId: string;
  session: InteractiveSession;
  messages: AgentToRendererMessage[];
  response?: ChoiceValues;
  responseAction?: string;
  responseAssetLabel?: string;
  snapshots?: Record<string, InteractiveSnapshot>;
};

export function choiceReplyText(
  instruction: string,
  label: string,
  { choice, comment, color, asset }: ChoiceValues,
  assetLabel = asset,
) {
  return [
    instruction,
    `Выбор: ${label} (${choice})`,
    ...(color ? [`Акцент: ${color}`] : []),
    ...(assetLabel ? [`Материал: ${assetLabel}`] : []),
    ...(comment ? [`Комментарий: ${comment}`] : []),
  ].join("\n");
}

export type InteractiveRequest = {
  messageId: string;
  action: string;
  values: ChoiceValues;
  libraryFolder?: string;
};

export function styleDocument(
  label: string,
  style: string,
  values: ChoiceValues,
  assetLabel = values.asset,
) {
  return [
    `# ${label}`,
    style,
    ...(values.color ? [`Акцент: ${values.color}`] : []),
    ...(assetLabel ? [`Материал: ${assetLabel}`] : []),
    ...(values.comment.trim() ? [`Пожелание: ${values.comment.trim()}`] : []),
    "",
  ].join("\n\n");
}
