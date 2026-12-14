import { useCallback, useEffect, useRef, useState } from "react";
import type { OpenProject } from "@/shared/api/projects";
import { apiRequest, ApiResponseError } from "@/shared/api/request";
import { useChatDrafts, emptyDraft, isCompactDraft } from "./draft-store";
import { applyChatResponse, pollChat, type Chat, type ChatResponse } from "./chat-poll";

type Snapshot = { data?: Chat; cursor: string; etag?: string };

function hasMessage(chat: Chat, id: string, role: "agent" | "author") {
  return chat.messages.some((entry) => entry.id === id && "role" in entry && entry.role === role);
}

export function useChatConnection(
  path: string,
  folder: string,
  onUpdated: (project: OpenProject) => void,
  onStartupPart: (part: "chat") => void,
) {
  const [data, setData] = useState<Chat>();
  const [offline, setOffline] = useState(false);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const latest = useRef<Snapshot>({ cursor: "" });
  const seen = useRef<string | undefined>(undefined);
  const pending = useRef(false);
  const generation = useRef(0);
  const retry = useCallback(() => {
    setChecking(true);
    setAttempt((n) => n + 1);
  }, []);
  const pendingId = useChatDrafts((state) =>
    state.drafts[path]?.sending ? undefined : state.drafts[path]?.messageId,
  );
  useEffect(() => {
    if (!pendingId || !data) return;
    useChatDrafts.getState().update(path, (draft) => {
      if (draft.messageId !== pendingId || draft.sending) return draft;
      const compact = isCompactDraft(path, draft.text);
      if (!hasMessage(data, pendingId, compact ? "agent" : "author")) return draft;
      return {
        ...emptyDraft,
        files: compact ? draft.files : [],
        version: draft.version + 1,
      };
    });
  }, [pendingId, data, path]);

  const accept = useCallback((response: ChatResponse, etag?: string) => {
    const value = applyChatResponse(latest.current.data, response);
    latest.current = { data: value, cursor: "cursor" in response ? response.cursor : "", etag };
    setData(value);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const start = generation.current;
      const current = () => !controller.signal.aborted && start === generation.current;
      try {
        if (pending.current) return;
        const snapshot = latest.current;
        const next = await pollChat(path, snapshot.cursor, snapshot.etag, controller.signal);
        if (!current()) return;
        if (next) accept(next.body, next.etag);
        const chat = latest.current.data;
        setOffline(false);
        onStartupPart("chat");
        if (snapshot.data?.running && !chat?.running && !chat?.issue) {
          const author = snapshot.data.messages.findLast(
            (entry) => "role" in entry && entry.role === "author",
          );
          if (
            author &&
            "turn" in author &&
            author.turn &&
            !chat?.messages.some((entry) => "turn" in entry && entry.turn === author.turn)
          ) {
            setNotice("Итог запроса неизвестен. Проверьте проект перед повторной отправкой.");
          }
        }
        const reload = chat?.reload;
        if (reload && seen.current !== reload) {
          const opened = await apiRequest<OpenProject>("/projects/open", "POST", { folder });
          if (current()) {
            seen.current = reload;
            onUpdated(opened);
          }
        }
      } catch {
        if (current()) {
          setOffline(true);
          onStartupPart("chat");
        }
      } finally {
        if (current()) setChecking(false);
        if (!controller.signal.aborted)
          timer = setTimeout(refresh, latest.current.data?.running ? 700 : 3000);
      }
    }
    void refresh();
    window.addEventListener("online", retry);
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener("online", retry);
    };
  }, [path, folder, onUpdated, onStartupPart, retry, attempt, accept]);

  async function submit(
    body: object,
    operation:
      "send" | "compact" | "interactive" | "interactive-cancel" | "interactive-close" = "send",
  ) {
    if (offline) throw new Error("Дождитесь восстановления связи. Черновик сохранён.");
    if (pending.current) throw new Error("Дождитесь подтверждения предыдущего запроса.");
    const query = new URLSearchParams({ since: latest.current.cursor });
    pending.current = true;
    generation.current++;
    setNotice("");
    try {
      accept(
        await apiRequest<ChatResponse>(
          `${path}/${operation}?${query}`,
          "POST",
          body,
          AbortSignal.timeout(15000),
        ),
      );
    } catch (error) {
      if (!(error instanceof ApiResponseError) || error.status >= 500) {
        setOffline(true);
        throw new Error("Нет подтверждения отправки. Проверьте историю перед повтором.", {
          cause: error,
        });
      }
      throw error;
    } finally {
      pending.current = false;
      retry();
    }
    return latest.current.data;
  }

  async function compact(messageId: string) {
    const chat = await submit({ messageId }, "compact");
    if (chat && !chat.running && !hasMessage(chat, messageId, "agent"))
      throw new Error(
        `${chat.issue ?? "Итог сжатия контекста Codex неизвестен."} Проверьте историю. Повторный ввод /compact создаст новую команду.`,
      );
  }

  function replace(chat: Chat) {
    generation.current++;
    accept(chat);
    retry();
  }
  return { data, offline, checking, retry, submit, compact, replace, notice };
}
