import type { ChoiceValues, InteractiveMessage } from "@bestgen/interactive-chat/message";

type CardDraft = { folded?: boolean; values?: ChoiceValues };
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
      values:
        typeof stored?.values?.choice === "string" && typeof stored.values.comment === "string"
          ? stored.values
          : undefined,
    };
    latest.set(key, draft);
    return draft;
  } catch {
    return {};
  }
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
