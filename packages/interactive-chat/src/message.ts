import type { AgentToRendererMessage } from "@a2ui/web_core/v1_0";
import { getComponentReferences } from "@a2ui/web_core/v1_0";
import type { AnimationValues } from "./animation";
import { catalog } from "./catalog";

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

export type ChoiceValues = { choice: string; comment: string };
export type InteractiveValues = ChoiceValues | AnimationValues;

export type InteractiveMessage = {
  surfaceId: string;
  session: InteractiveSession;
  messages: AgentToRendererMessage[];
  response?: InteractiveValues;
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
  { choice, comment }: ChoiceValues,
) {
  return [
    instruction,
    ...(label ? [`Выбор: ${label} (${choice})`] : []),
    ...(comment ? [`Комментарий: ${comment}`] : []),
  ].join("\n");
}

export type InteractiveRequest = {
  messageId: string;
  action: string;
  values: InteractiveValues;
  shownText?: string;
  submissionId?: string;
};

export type CancelInteractiveRequest = { messageId: string; deliveryId: string };
