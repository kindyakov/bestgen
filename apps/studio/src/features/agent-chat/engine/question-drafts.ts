import type { ChatQuestion } from "@bestgen/workerdeck/chat";

export type QuestionDraft = { selected: string[]; text: string };
type Fields = Partial<Record<number, QuestionDraft>>;
type Entry = { id: string; fields: Fields; expiration?: ReturnType<typeof setTimeout> };

const pendingDrafts = new Map<string, Entry>();

function discard(path: string, entry: Entry) {
  if (pendingDrafts.get(path) !== entry) return;
  clearTimeout(entry.expiration);
  pendingDrafts.delete(path);
}

export function keepQuestionDraftFor(path: string, id?: string) {
  const entry = pendingDrafts.get(path);
  if (entry && entry.id !== id) discard(path, entry);
}

export function clearQuestionDraft(path: string, id: string) {
  const entry = pendingDrafts.get(path);
  if (entry?.id === id) discard(path, entry);
}

export function readQuestionDraft(path: string, id: string): Fields {
  const entry = pendingDrafts.get(path);
  return entry?.id === id ? entry.fields : {};
}

export function saveQuestionDraft(
  path: string,
  question: ChatQuestion,
  index: number,
  draft: QuestionDraft,
) {
  keepQuestionDraftFor(path, question.id);
  let entry = pendingDrafts.get(path);
  if (!entry) {
    const newEntry: Entry = { id: question.id, fields: {} };
    pendingDrafts.set(path, newEntry);
    const expiresAt = question.expiresAt;
    if (expiresAt !== undefined) {
      const expire = () => {
        const remaining = expiresAt - Date.now();
        if (remaining <= 0) discard(path, newEntry);
        else newEntry.expiration = setTimeout(expire, Math.min(remaining, 2_147_483_647));
      };
      expire();
    }
    entry = newEntry;
  }
  entry.fields = { ...entry.fields, [index]: draft };
  return entry.fields;
}
