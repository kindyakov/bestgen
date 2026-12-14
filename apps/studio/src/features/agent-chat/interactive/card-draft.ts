import { reviewValues } from "@bestgen/interactive-chat/review";
import { readAnimationValues } from "@bestgen/interactive-chat/animation";
import { maxSceneCommentLength, readStoryboardValues } from "@bestgen/interactive-chat/storyboard";
import type { InteractiveMessage, InteractiveValues } from "@bestgen/interactive-chat/message";

export type CardDraft = {
  folded?: boolean;
  values?: InteractiveValues;
  sceneRemarks?: Record<string, string>;
};
const latest = new Map<string, CardDraft>();

export function interactiveDraftKey(
  chat: string,
  turn: string | undefined,
  messageId: string,
  { session, originSession, surfaceId }: InteractiveMessage,
) {
  const origin = originSession ?? session;
  return `bestgen.card-draft:${JSON.stringify([chat, origin.sessionId, origin.conversation, turn, messageId, surfaceId])}`;
}

export function readCardDraft(key: string): CardDraft {
  const cached = latest.get(key);
  if (cached) return cached;
  try {
    const stored: CardDraft | null = JSON.parse(localStorage.getItem(key) ?? "null");
    const draft: CardDraft = {
      folded: stored?.folded === true,
      values: readValues(stored?.values),
      sceneRemarks: readRemarks(stored?.sceneRemarks),
    };
    latest.set(key, draft);
    return draft;
  } catch {
    return {};
  }
}

function readValues(values: InteractiveValues | undefined) {
  if (
    values &&
    "choice" in values &&
    typeof values.choice === "string" &&
    typeof values.comment === "string"
  ) {
    const { choice, comment, color, asset } = values;
    return {
      choice,
      comment,
      ...(typeof color === "string" && { color }),
      ...(typeof asset === "string" && { asset }),
    };
  }
  return (
    readStoryboardValues(values) ??
    reviewValues.safeParse(values).data ??
    readAnimationValues(values)
  );
}

function readRemarks(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  return Object.fromEntries(
    Object.entries(value).filter(
      ([, comment]) => typeof comment === "string" && comment.length <= maxSceneCommentLength,
    ),
  );
}

export function saveCardDraft(key: string, change: CardDraft) {
  const draft = { ...readCardDraft(key), ...change };
  latest.set(key, draft);
  try {
    if (draft.folded || draft.values) localStorage.setItem(key, JSON.stringify(draft));
    else localStorage.removeItem(key);
  } catch {
    // Keep the draft in memory if the browser blocks storage or runs out of space.
  }
}
