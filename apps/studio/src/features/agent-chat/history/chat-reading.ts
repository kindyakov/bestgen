import type { ChatMessage } from "@bestgen/workerdeck/chat";
import { useLayoutEffect, useRef, useState } from "react";

type ReadingPosition = {
  anchor?: string;
  offset: number;
  read?: string;
  stream?: string;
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
  const interrupted = useRef(false);
  const heldScrollTop = useRef<number>(undefined);
  const viewportSize = useRef<{ width: number; height: number }>(undefined);
  const track = useRef(() => {});
  const key = `bestgen.chat-reading:${chatPath}`;
  const [progress, setProgress] = useState(1);
  const [activeRequest, setActiveRequest] = useState<string>();
  const [scrollbarWidth, setScrollbarWidth] = useState(0);
  const [unread, setUnread] = useState<{ count: number; first?: string }>({ count: 0 });

  function latest() {
    const element = viewport.current;
    if (!element || !position.current) return;
    heldScrollTop.current = undefined;
    position.current.following = true;
    element.scrollTop = element.scrollHeight;
    track.current();
  }

  function jump(id: string, match?: DOMRect) {
    const element = viewport.current;
    const row = rows.current.get(id);
    if (!element || !row || !position.current) return;
    heldScrollTop.current = undefined;
    position.current.following = false;
    const bounds = element.getBoundingClientRect();
    const target = match ?? row.getBoundingClientRect();
    const offset = match ? Math.min(120, bounds.height / 3) : 14;
    element.scrollTop += target.top - bounds.top - offset;
    track.current();
  }

  useLayoutEffect(() => {
    const scroll = viewport.current;
    const body = content.current;
    if (!ready || !scroll || !body) return;
    const element = scroll;
    const saved = position.current ? undefined : readPosition(key);
    if (saved) interrupted.current = true;
    const current = (position.current ??= saved ?? { offset: 0, following: true });
    const previousStream = current.stream;
    if (previousStream && previousStream !== streamId) {
      const beforeStream = messages.findIndex(
        ({ id }) => id === previousStream.slice("stream:".length),
      );
      const reply = messages[beforeStream + 1];
      if (reply?.role === "agent" && current.read === messages[beforeStream]?.id)
        current.read = reply.id;
      current.stream = undefined;
    }
    const items = messages.map(({ id }) => id).concat(streamId ?? []);
    function update() {
      if (document.hidden || !element.clientHeight) return;
      const top = element.getBoundingClientRect().top;
      const bottom = top + element.clientHeight;
      const available = element.scrollHeight - element.clientHeight;
      const atBottom = available - element.scrollTop <= bottomTolerance;
      setScrollbarWidth(element.offsetWidth - element.clientWidth);
      const reading = heldScrollTop.current === undefined;
      if (reading) current.following = atBottom;
      setProgress(atBottom ? 1 : Math.max(0, element.scrollTop / available));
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
          if (reading) current.offset = top - rect.top;
        }
        if (rect.top < bottom - 8) lastVisible = index;
      }
      if (reading && current.following) lastVisible = items.length - 1;
      const start = atBottom ? messages.length - 1 : items.indexOf(firstVisible ?? "");
      for (let i = start; i >= 0; i--) {
        if (messages[i]?.role === "author") {
          setActiveRequest(messages[i]!.id);
          break;
        }
      }
      if (reading && firstVisible) current.anchor = firstVisible;
      if (reading && lastVisible > readThrough) {
        if (streamId && items[lastVisible] === streamId) {
          current.stream = streamId;
          current.read = messages.at(-1)?.id;
        } else {
          current.read = items[lastVisible];
        }
      }
      const unreadFrom = items.indexOf(current.read ?? "") + 1;
      const remaining = items.slice(unreadFrom).filter((id) => id !== current.stream);
      setUnread((old) =>
        old.count === remaining.length && old.first === remaining[0]
          ? old
          : { count: remaining.length, first: remaining[0] },
      );
      savePosition(key, current);
    }
    track.current = update;
    function resizePending() {
      return (
        viewportSize.current?.width !== element.clientWidth ||
        viewportSize.current?.height !== element.clientHeight
      );
    }
    function maintainPosition() {
      if (document.hidden) {
        interrupted.current = true;
        return;
      }
      if (!element.clientHeight) return;
      const resized = resizePending();
      viewportSize.current = { width: element.clientWidth, height: element.clientHeight };
      if (interrupted.current || (resized && !current.following)) {
        const unreadFrom = items.indexOf(current.read ?? "") + 1;
        const missed =
          interrupted.current && items.slice(unreadFrom).some((id) => id !== current.stream);
        interrupted.current = false;
        if (missed || !current.following) {
          const anchor = rows.current.get(current.anchor ?? "");
          const lastRead = rows.current.get(current.read ?? "");
          const bounds = element.getBoundingClientRect();
          if (anchor) {
            element.scrollTop += anchor.getBoundingClientRect().top - bounds.top + current.offset;
          } else if (lastRead) {
            element.scrollTop += lastRead.getBoundingClientRect().bottom - bounds.bottom;
          } else if (missed) {
            element.scrollTop = 0;
          }
          current.following = false;
          heldScrollTop.current = element.scrollTop;
        }
      }
      if (current.following) element.scrollTop = element.scrollHeight;
      update();
    }
    maintainPosition();
    let frame = 0;
    function onScroll() {
      if (document.hidden || !element.clientHeight) return;
      if (resizePending()) {
        maintainPosition();
        return;
      }
      if (heldScrollTop.current !== undefined) {
        // Restoring scrollTop emits a scroll event even when the author did not scroll.
        if (Math.abs(element.scrollTop - heldScrollTop.current) < 1) return;
        heldScrollTop.current = undefined;
      }
      current.following =
        element.scrollHeight - element.clientHeight - element.scrollTop <= bottomTolerance;
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          update();
        });
    }
    const observer = new ResizeObserver(maintainPosition);
    observer.observe(element);
    observer.observe(body);
    document.addEventListener("visibilitychange", maintainPosition);
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      document.removeEventListener("visibilitychange", maintainPosition);
      element.removeEventListener("scroll", onScroll);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [key, messages, ready, streamId]);

  return { viewport, content, rows, progress, activeRequest, scrollbarWidth, unread, latest, jump };
}
