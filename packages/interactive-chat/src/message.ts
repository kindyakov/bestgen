import type { AgentToRendererMessage } from "@a2ui/web_core/v1_0";
import { getComponentReferences } from "@a2ui/web_core/v1_0";
import type { AnimationValues } from "./catalog/animation";
import type { ReviewValues } from "./catalog/review";
import { catalog } from "./catalog/catalog";
import type { StoryboardScene, StoryboardValues } from "./catalog/storyboard";

export function surfaceComponents(messages: AgentToRendererMessage[]) {
  const nodes = messages.flatMap((message) => {
    if ("createSurface" in message) return message.createSurface.components ?? [];
    if ("updateComponents" in message) return message.updateComponents.components;
    return [];
  });
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const visible = new Set<string>();
  const visit = (id: string) => {
    const node = byId.get(id);
    if (!node || visible.has(id)) return;
    visible.add(id);
    for (const [child] of getComponentReferences(node, catalog)) visit(child);
  };
  visit("root");
  return [...byId.values()].filter(({ id }) => visible.has(id));
}

export type InteractiveSession = { sessionId: string; conversation: number };

export type ChoiceValues = { choice: string; comment: string; color?: string; asset?: string };
export type InteractiveValues = ChoiceValues | AnimationValues | ReviewValues | StoryboardValues;

export type InteractiveAsset = { value: string; label: string; source: "variant" | "library" };

export type InteractiveSnapshot =
  { mediaId: string; kind: "image" | "html" | "audio" } | { unavailable: true };

export const interactiveMediaKey = (kind: "image" | "html", file: string) => `${kind}:${file}`;

export type InteractiveMessage = {
  surfaceId: string;
  session: InteractiveSession;
  originSession?: InteractiveSession;
  messages: AgentToRendererMessage[];
  response?: InteractiveValues;
  responseAction?: string;
  responseAssetLabel?: string;
  snapshots?: Record<string, InteractiveSnapshot>;
  scenes?: StoryboardScene[];
  closed?: boolean;
  delivery?: InteractiveDelivery;
};

export type InteractiveDelivery = {
  id: string;
  text: string;
  status: "queued" | "sending" | "unknown" | "failed";
};

export function choiceReplyText(
  instruction: string,
  label: string | undefined,
  { choice, comment, color, asset }: ChoiceValues,
  assetLabel = asset,
) {
  return [
    instruction,
    ...(label ? [`Выбор: ${label} (${choice})`] : []),
    ...(color ? [`Акцент: ${color}`] : []),
    ...(assetLabel ? [`Материал: ${assetLabel}`] : []),
    ...(comment ? [`Комментарий: ${comment}`] : []),
  ].join("\n");
}

export type InteractiveRequest = {
  messageId: string;
  action: string;
  values: InteractiveValues;
  libraryFolder?: string;
  shownText?: string;
  submissionId?: string;
};

export type CancelInteractiveRequest = { messageId: string; deliveryId: string };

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
