"use client";

import type { ChatMessage } from "@bestgen/workerdeck/chat";
import { Input } from "@ui-sdk/react/input";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import { ArrowDown, ChevronDown, ChevronUp, List, Search, X } from "lucide-react";
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import "./chat-history.css";

const iconButton = "size-8 min-h-8 shrink-0 px-0";
const textInput =
  "min-w-0 flex-1 rounded-md border border-edge bg-canvas px-2 py-1.5 text-sm text-ink";
const time = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });
const matchesName = "bestgen-chat-matches";
const activeName = "bestgen-chat-active-match";
type Match = { id: string; range: Range };

function findMatches(root: HTMLElement, search: string): Match[] {
  const phrase = search.trim();
  if (!phrase) return [];
  const regex = new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  return [...root.querySelectorAll<HTMLElement>("[data-search-message]")].flatMap((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return node.parentElement?.closest(
          "button, [data-streamdown='code-block-header'], [aria-hidden=true], [role=status], [role=alert]",
        )
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT;
      },
    });
    const spans: { node: Node; start: number; end: number }[] = [];
    let text = "";
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const content = node.textContent ?? "";
      if (!content) continue;
      spans.push({ node, start: text.length, end: text.length + content.length });
      text += content;
    }
    return [...text.matchAll(regex)].flatMap(({ 0: phrase, index }) => {
      const endIndex = index + phrase.length;
      const start = spans.find((part) => part.end > index);
      const end = spans.find((part) => part.end >= endIndex);
      if (!start || !end || !element.dataset.searchMessage) return [];
      const range = document.createRange();
      range.setStart(start.node, index - start.start);
      range.setEnd(end.node, endIndex - end.start);
      return [{ id: element.dataset.searchMessage, range }];
    });
  });
}

export function ChatSearch({
  content,
  active,
  jump,
}: {
  content: RefObject<HTMLDivElement | null>;
  active: boolean;
  jump: (id: string, match?: DOMRect) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [count, setCount] = useState(0);
  const [index, setIndex] = useState(0);
  const matches = useRef<Match[]>([]);
  const jumpTo = useRef(jump);

  useLayoutEffect(() => {
    jumpTo.current = jump;
  });

  function show() {
    if (open) {
      input.current?.select();
      return;
    }
    returnFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setQuery("");
    setIndex(0);
    returnFocus.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!active) return;
    function onKey(event: KeyboardEvent) {
      const chat = trigger.current?.closest("[data-agent-chat]");
      if (event.defaultPrevented || event.isComposing || !chat?.contains(document.activeElement))
        return;
      if (
        (event.code !== "KeyF" && event.key.toLowerCase() !== "f") ||
        (!event.ctrlKey && !event.metaKey) ||
        event.altKey ||
        event.shiftKey
      )
        return;
      if (document.activeElement?.closest('[role="dialog"]')) return;
      event.preventDefault();
      show();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  useLayoutEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !content.current) return;
    const body = content.current;
    function refresh(scroll: boolean) {
      const found = findMatches(body, query);
      matches.current = found;
      setCount(found.length);
      if (typeof Highlight === "function") {
        CSS.highlights.set(matchesName, new Highlight(...found.map(({ range }) => range)));
      }
      const match = found[index % found.length];
      if (match) {
        if (typeof Highlight === "function") {
          const current = new Highlight(match.range);
          current.priority = 1;
          CSS.highlights.set(activeName, current);
        }
        if (scroll) jumpTo.current(match.id, match.range.getBoundingClientRect());
      } else {
        CSS.highlights?.delete(activeName);
      }
    }
    refresh(true);
    const observer = new MutationObserver(() => refresh(false));
    observer.observe(body, { childList: true, characterData: true, subtree: true });
    return () => {
      observer.disconnect();
      CSS.highlights?.delete(matchesName);
      CSS.highlights?.delete(activeName);
    };
  }, [content, index, open, query]);

  function move(direction: 1 | -1) {
    const length = matches.current.length;
    if (length) setIndex((current) => ((current % length) + direction + length) % length);
  }

  return (
    <div className="absolute top-2 right-5 z-10 max-w-[calc(100%-1.75rem)]">
      <ActionButton
        ref={trigger}
        aria-label="Найти в чате"
        aria-keyshortcuts="Control+F Meta+F"
        aria-expanded={open}
        title="Найти в чате (Ctrl+F)"
        disabled={!active}
        className={`${iconButton} shadow-sm`}
        onClick={show}
        hidden={open}
      >
        <Search aria-hidden className="size-4" />
      </ActionButton>
      {open && (
        <div
          className="flex min-w-0 items-center gap-1 rounded-lg border border-edge bg-panel p-1 shadow-lg"
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              close();
            } else if (event.key === "Enter" && event.target === input.current) {
              event.preventDefault();
              move(event.shiftKey ? -1 : 1);
            }
          }}
        >
          <Input
            ref={input}
            value={query}
            aria-label="Поиск по чату"
            placeholder="Поиск по чату"
            className={`${textInput} w-36`}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(0);
            }}
          />
          <output
            aria-live="polite"
            className="min-w-8 max-w-16 text-center text-xs tabular-nums text-subtle"
          >
            {query.trim() ? (count ? `${(index % count) + 1} / ${count}` : "Не найдено") : ""}
          </output>
          <ActionButton
            className={iconButton}
            intent="quiet"
            disabled={!count}
            aria-label="Предыдущее совпадение"
            onClick={() => move(-1)}
          >
            <ChevronUp aria-hidden className="size-4" />
          </ActionButton>
          <ActionButton
            className={iconButton}
            intent="quiet"
            disabled={!count}
            aria-label="Следующее совпадение"
            onClick={() => move(1)}
          >
            <ChevronDown aria-hidden className="size-4" />
          </ActionButton>
          <ActionButton
            className={iconButton}
            intent="quiet"
            aria-label="Закрыть поиск"
            onClick={close}
          >
            <X aria-hidden className="size-4" />
          </ActionButton>
        </div>
      )}
    </div>
  );
}

export function ChatNavigator({
  messages,
  activeRequest,
  scrollbarWidth,
  jump,
}: {
  messages: readonly ChatMessage[];
  activeRequest: string | undefined;
  scrollbarWidth: number;
  jump: (id: string) => void;
}) {
  const authors = useMemo(() => messages.filter(({ role }) => role === "author"), [messages]);
  const [filter, setFilter] = useState("");
  if (!authors.length) return null;
  const results = authors.flatMap((message, index) => {
    const text = message.text.trim().replace(/\s+/g, " ") || "Вложение";
    return text.toLowerCase().includes(filter.trim().toLowerCase())
      ? [{ ...message, number: index + 1, title: text }]
      : [];
  });

  return (
    <div
      className="pointer-events-none absolute inset-y-14 z-20 flex w-5 items-center"
      style={{ right: scrollbarWidth + 2 }}
    >
      <Popover
        openOnHover
        delay={180}
        closeDelay={180}
        onOpenChange={(open) => {
          if (!open) setFilter("");
        }}
      >
        <PopoverTrigger
          aria-label="Навигатор запросов"
          title="Навигатор запросов"
          render={
            <ActionButton
              intent="quiet"
              className="chat-history-rail pointer-events-auto w-full min-w-0 px-0"
            />
          }
        >
          {authors.map(({ id }) => (
            <span key={id} aria-hidden data-request-id={id} aria-current={id === activeRequest} />
          ))}
        </PopoverTrigger>
        <PopoverContent
          side="left"
          sideOffset={8}
          initialFocus="[data-history-filter]"
          className="pointer-events-auto z-40 flex max-h-[min(26rem,70svh)] w-[min(21rem,calc(100vw-2.5rem))] flex-col gap-1.5 rounded-lg border border-edge bg-panel p-1.5 text-ink shadow-lg"
        >
          <PopoverTitle className="flex items-center gap-2 px-1 text-sm font-semibold">
            <List aria-hidden className="size-4 text-subtle" />
            Запросы автора
          </PopoverTitle>
          <Input
            data-history-filter
            aria-label="Фильтр запросов"
            placeholder="Фильтр запросов"
            className={`${textInput} min-h-7! py-1! text-xs!`}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {results.length ? (
            <ol className="chat-request-list min-h-0 overflow-y-auto overscroll-contain">
              {results.map(({ id, number, title, createdAt }) => {
                const label = title.length > 100 ? `${title.slice(0, 100)}…` : title;
                return (
                  <li key={id} ref={id === activeRequest ? revealRequest : undefined}>
                    <PopoverClose
                      render={
                        <ActionButton
                          intent="quiet"
                          aria-current={id === activeRequest}
                          className="h-7! min-h-7! w-full justify-start gap-1.5! px-1! py-0! text-left text-xs! font-normal!"
                        />
                      }
                      aria-label={`Запрос ${number}. ${label}`}
                      onClick={() => jump(id)}
                    >
                      <span
                        className="shrink-0 text-right text-subtle tabular-nums"
                        style={{ width: `${String(authors.length).length}ch` }}
                      >
                        {number}
                      </span>
                      <span title={label} className="flex-1 truncate">
                        {label}
                      </span>
                      {createdAt !== undefined && Number.isFinite(createdAt) && (
                        <time className="text-subtle tabular-nums">{time.format(createdAt)}</time>
                      )}
                    </PopoverClose>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p role="status" className="p-2 text-xs text-subtle">
              Запросы не найдены
            </p>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

function revealRequest(row: HTMLLIElement | null) {
  if (!row) return;
  const frame = requestAnimationFrame(() => row.scrollIntoView({ block: "nearest" }));
  return () => cancelAnimationFrame(frame);
}

export function ChatReadingActions({
  progress,
  unread,
  latest,
  jump,
}: {
  progress: number;
  unread: { count: number; first?: string };
  latest: () => void;
  jump: (id: string) => void;
}) {
  if (progress === 1 && !unread.count) return null;
  return (
    <div className="absolute right-5 bottom-2 z-10 flex max-w-[calc(100%-1.75rem)] items-center gap-1.5">
      {unread.first && (
        <ActionButton
          className="min-h-8 min-w-0 px-2 text-xs whitespace-normal shadow-sm"
          aria-label={`К непрочитанным сообщениям, новых: ${unread.count}`}
          onClick={() => {
            if (unread.first) jump(unread.first);
          }}
        >
          Новых сообщений: {unread.count}
        </ActionButton>
      )}
      <ActionButton
        className={`${iconButton} shadow-sm`}
        aria-label="К последнему сообщению"
        title="К последнему сообщению"
        onClick={latest}
      >
        <ArrowDown aria-hidden className="size-4" />
      </ActionButton>
    </div>
  );
}
