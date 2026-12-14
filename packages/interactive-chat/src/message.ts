import type { AgentToRendererMessage } from "@a2ui/web_core/v1_0";

export function surfaceComponents(messages: AgentToRendererMessage[]) {
  return messages.flatMap((message) => {
    if ("createSurface" in message) return message.createSurface.components ?? [];
    if ("updateComponents" in message) return message.updateComponents.components;
    return [];
  });
}

export type InteractiveSession = { sessionId: string; conversation: number };

export type ChoiceValues = { choice: string; comment: string };

export type InteractiveMessage = {
  surfaceId: string;
  session: InteractiveSession;
  messages: AgentToRendererMessage[];
  response?: ChoiceValues;
};

export function choiceReplyText(
  instruction: string,
  label: string,
  { choice, comment }: ChoiceValues,
) {
  return [
    instruction,
    `Выбор: ${label} (${choice})`,
    ...(comment ? [`Комментарий: ${comment}`] : []),
  ].join("\n");
}

export type InteractiveRequest = {
  messageId: string;
  action: string;
  values: ChoiceValues;
};
