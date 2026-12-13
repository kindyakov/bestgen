import type { ChatMessage } from "@bestgen/workerdeck/chat";
import { useLayoutEffect, useRef, useState } from "react";

type ReadingPosition = {
  anchor?: string;
  offset: number;
  read?: string;
  following: boolean;
};

const bottomTolerance = 12;

function readPosition(key: string): ReadingPosition | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (saved && Number.isFinite(saved.offset) && typeof saved.following === "boolean") {
      return saved;
    }
  } catch {
    // History stays readable when embedded webview storage is unavailable.
  }
}

function savePosition(key: string, value: ReadingPosition) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // A private WebView can deny writes even when localStorage is readable.
  }
}

export function useChatReading(
  chatPath: string,
  ready: boolean,
  messages: readonly ChatMessage[],
  streamId: string | undefined,
) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const rows = useRef(new Map<string, HTMLDivElement>());
  const position = useRef<ReadingPosition>(undefined);
  const streamingRead = useRef<string>(undefined);
  const track = useRef(() => {});
  const key = `bestgen.chat-reading:${chatPath}`;
  const [progress, setProgress] = useState(1);
  const [unread, setUnread] = useState<{ count: number; first?: string }>({ count: 0 });

  function latest() {
    const element = viewport.current;
    if (!element || !position.current) return;
    position.current.following = true;
    element.scrollTop = element.scrollHeight;
    track.current();
  }

  function jump(id: string, match?: DOMRect) {
    const element = viewport.current;
    const row = rows.current.get(id);
    if (!element || !row || !position.current) return;
    position.current.following = false;
    const bounds = element.getBoundingClientRect();
    const target = match ?? row.getBoundingClientRect();
    const offset = match ? Math.min(120, bounds.height / 3) : 14;
    element.scrollTop += target.top - bounds.top - offset;
    track.current();
  }

  useLayoutEffect(() => {
    const element = viewport.current;
    const body = content.current;
    if (!ready || !element || !body) return;
    if (!position.current) {
      position.current = readPosition(key) ?? { offset: 0, following: true };
      const { following, anchor, offset } = position.current;
      const row = anchor ? rows.current.get(anchor) : undefined;
      if (following || !row) {
        element.scrollTop = element.scrollHeight;
      } else {
        element.scrollTop +=
          row.getBoundingClientRect().top - element.getBoundingClientRect().top + offset;
      }
    }
    const current = position.current;
    const previousStream = streamingRead.current;
    if (previousStream && previousStream !== streamId) {
      const beforeStream = messages.findIndex(
        ({ id }) => id === previousStream.slice("stream:".length),
      );
      const reply = messages[beforeStream + 1];
      if (reply?.role === "agent" && current.read === messages[beforeStream]?.id)
        current.read = reply.id;
      streamingRead.current = undefined;
    }
    function update() {
      const top = element!.getBoundingClientRect().top;
      const bottom = top + element!.clientHeight;
      const available = element!.scrollHeight - element!.clientHeight;
      current.following = available - element!.scrollTop <= bottomTolerance;
      setProgress(current.following ? 1 : Math.max(0, element!.scrollTop / available));
      const items = messages.map(({ id }) => id).concat(streamId ?? []);
      const readThrough = items.indexOf(current.read ?? "");
      let firstVisible: string | undefined;
      let lastVisible = -1;
      for (let index = 0; index < items.length; index++) {
        const id = items[index]!;
        const rect = rows.current.get(id)?.getBoundingClientRect();
        if (!rect || rect.bottom <= top) continue;
        if (rect.top >= bottom) break;
        if (!firstVisible) {
          firstVisible = id;
          current.offset = top - rect.top;
        }
        if (rect.top < bottom - 8) lastVisible = index;
      }
      if (current.following) lastVisible = items.length - 1;
      current.anchor = firstVisible ?? current.anchor;
      if (lastVisible > readThrough) {
        if (streamId && items[lastVisible] === streamId) {
          streamingRead.current = streamId;
          current.read = messages.at(-1)?.id;
        } else {
          current.read = items[lastVisible];
        }
      }
      const unreadFrom = items.indexOf(current.read ?? "") + 1;
      const remaining = items
        .slice(unreadFrom)
        .filter((id) => !streamId || id !== streamingRead.current);
      setUnread((old) =>
        old.count === remaining.length && old.first === remaining[0]
          ? old
          : { count: remaining.length, first: remaining[0] },
      );
      savePosition(key, current);
    }
    track.current = update;
    function maintainPosition() {
      if (current.following) element!.scrollTop = element!.scrollHeight;
      update();
    }
    maintainPosition();
    let frame = 0;
    function onScroll() {
      current.following =
        element!.scrollHeight - element!.clientHeight - element!.scrollTop <= bottomTolerance;
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          update();
        });
    }
    const observer = new ResizeObserver(maintainPosition);
    observer.observe(element);
    observer.observe(body);
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      element.removeEventListener("scroll", onScroll);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [key, messages, ready, streamId]);

  return { viewport, content, rows, progress, unread, latest, jump };
}
