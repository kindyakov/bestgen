import { randomUUID } from "node:crypto";
import type { ChatChange, ChatState } from "@bestgen/workerdeck/chat";

type History = {
  id: string;
  version: number;
  entries: Map<number, { addedAt?: number; changedAt?: number }>;
};
const histories = new WeakMap<ChatState, History>();

function historyFor(chat: ChatState) {
  let history = histories.get(chat);
  if (!history) {
    history = { id: randomUUID(), version: 0, entries: new Map() };
    histories.set(chat, history);
  }
  return history;
}

export function trackAppendedMessages(chat: ChatState, previousLength: number) {
  if (previousLength === chat.messages.length) return;
  const history = historyFor(chat);
  const version = ++history.version;
  for (let index = previousLength; index < chat.messages.length; index++) {
    history.entries.set(index, { addedAt: version });
  }
}

export function trackChangedMessages(chat: ChatState, indexes: readonly number[]) {
  if (!indexes.length) return;
  const history = historyFor(chat);
  const version = ++history.version;
  for (const index of indexes) {
    history.entries.set(index, { ...history.entries.get(index), changedAt: version });
  }
}

export function chatHistoryUpdate(chat: ChatState, since: string) {
  const history = historyFor(chat);
  const cursor = `${history.id}:${history.version}`;
  if (since === cursor) return { cursor };
  const [id, revision, extra] = since.split(":");
  const version = Number(revision);
  if (
    id !== history.id ||
    extra !== undefined ||
    revision !== String(version) ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    version >= history.version
  ) {
    return { cursor, messages: chat.messages };
  }

  const changes: ChatChange[] = [];
  for (const [index, { addedAt = 0, changedAt = 0 }] of history.entries) {
    const entry = chat.messages[index];
    if (!entry) continue;
    if (addedAt > version) changes.push({ index, entry });
    else if (changedAt > version && "kind" in entry && entry.kind === "tool")
      changes.push({ index, status: entry.status, result: entry.result });
    else if (changedAt > version) changes.push({ index, entry });
  }
  return { cursor, changes };
}
