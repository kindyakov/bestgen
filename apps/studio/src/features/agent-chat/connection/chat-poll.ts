import type { ChatPoll, ChatState } from "@bestgen/workerdeck/chat";

export type Chat = ChatState & { available: boolean };
export type ChatResponse = Chat | ChatPoll;

export function applyChatResponse(previous: Chat | undefined, response: ChatResponse): Chat {
  if (!("cursor" in response)) return response;
  const { cursor: _cursor, messages, changes, ...state } = response;
  if (messages) return { ...state, messages };

  const history = previous?.messages ?? [];
  if (!changes?.length) return { ...state, messages: history };

  const updated = history.slice();
  for (const change of changes) {
    if ("entry" in change) {
      updated[change.index] = change.entry;
    } else {
      const existing = updated[change.index];
      if (existing && "kind" in existing && existing.kind === "tool") {
        updated[change.index] = { ...existing, status: change.status, result: change.result };
      }
    }
  }
  return { ...state, messages: updated };
}

export async function pollChat(path: string, cursor: string, etag?: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ since: cursor });
  const response = await fetch(`/api/bestgen${path}?${query}`, {
    cache: "no-store",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
      : AbortSignal.timeout(15000),
    headers: etag ? { "If-None-Match": etag } : undefined,
  });
  if (response.status === 304) return undefined;
  const body = await response.json().catch(() => undefined);
  if (!response.ok || !body)
    throw new Error(body?.message ?? "Локальный сервер Bestgen недоступен.");
  return { body: body as ChatResponse, etag: response.headers.get("ETag") ?? undefined };
}
