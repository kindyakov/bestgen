import { reviewValues } from "@bestgen/interactive-chat/review";
import { readAnimationValues } from "@bestgen/interactive-chat/animation";
import type { InteractiveMessage, InteractiveValues } from "@bestgen/interactive-chat/message";

type CardDraft = { folded?: boolean; values?: InteractiveValues };
const latest = new Map<string, CardDraft>();

export function interactiveDraftKey(
  chat: string,
  turn: string | undefined,
  messageId: string,
  { session, surfaceId }: InteractiveMessage,
) {
  return `bestgen.card-draft:${JSON.stringify([chat, session.sessionId, session.conversation, turn, messageId, surfaceId])}`;
}

export function readCardDraft(key: string): CardDraft {
  const cached = latest.get(key);
  if (cached) return cached;
  try {
    const stored: CardDraft | null = JSON.parse(localStorage.getItem(key) ?? "null");
    const draft: CardDraft = {
      folded: stored?.folded === true,
      values: readValues(stored?.values),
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
  return reviewValues.safeParse(values).data ?? readAnimationValues(values);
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
