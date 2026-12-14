"use client";

import type { InteractiveRequest } from "@bestgen/interactive-chat/message";
import type { ChatEntry, ChatMessage, ChatState, ChatSubagent } from "@bestgen/workerdeck/chat";
import {
  Loader,
  Message,
  MessageContent,
  ToolCallCard,
  formatCost,
  formatDuration,
  type ToolCallItem,
} from "@workerdeck/ui";
import { ChevronDown, List, MessageSquareText } from "lucide-react";
import { memo, type MouseEvent, useId, useMemo, useState } from "react";
import type { BriefField } from "@/shared/api/brief";
import { projectFileUrl, type OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import type { ChatAudio } from "./chat-audio-dialog";
import { ChatImageGallery, ChatImageTrigger, type ChatImage } from "./chat-image-viewer";
import { SubagentStrip } from "./engine/subagent-strip";
import { ChatNavigator, ChatReadingActions, ChatSearch } from "./history/chat-history-controls";
import { ChatAgentResponse, CopyChatMessage } from "./history/chat-message-copy";
import { useChatReading } from "./history/chat-reading";
import { InteractiveCard } from "./interactive/interactive-card";
import { interactiveDraftKey } from "./interactive/card/card-draft";

type ToolEntry = Extract<ChatEntry, { kind: "tool" }>;
type SummaryEntry = Extract<ChatEntry, { kind: "result" }>;
type ToolEntries = [ToolEntry, ...ToolEntry[]];
type ChatRow = Exclude<ChatEntry, ToolEntry> | { id: string; tools: ToolEntries };
const documentByPath = new Map<string, BriefField>([
  ["/scenario.md", "scenario"],
  ["/design.md", "design"],
  ["/narration.md", "narration"],
]);
const localStudioHosts = new Set(["127.0.0.1", "localhost"]);

function projectLinkPath(pathname: string) {
  try {
    const parts = pathname.slice(1).split("/").map(decodeURIComponent);
    if (parts.some((part) => !part || part === "." || part === ".." || /[/\\]/.test(part))) return;
    return parts.join("/");
  } catch {
    return undefined;
  }
}

function groupTools(entries: readonly ChatEntry[]): ChatRow[] {
  const rows: ChatRow[] = [];
  for (const entry of entries) {
    if ("kind" in entry && entry.kind === "tool") {
      const previous = rows.at(-1);
      if (previous && "tools" in previous) previous.tools.push(entry);
      else rows.push({ id: entry.id, tools: [entry] });
    } else {
      rows.push(entry);
    }
  }
  return rows;
}

function ToolCard({ entry }: { entry: ToolEntry }) {
  const item: ToolCallItem = {
    id: entry.id,
    kind: "tool_call",
    name: entry.name,
    status: entry.status,
    input:
      entry.input === undefined
        ? "Подробности вызова не сохранены."
        : (entry.input ?? "Вызов без параметров."),
    result: entry.result,
    parentToolUseId: null,
  };
  return <ToolCallCard item={item} />;
}

function ToolRun({ tools }: { tools: ToolEntries }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const errors = tools.filter((item) => item.status === "failed" || item.result?.isError).length;
  const running = tools.some((item) => item.status === "running");

  if (tools.length === 1) return <ToolCard entry={tools[0]} />;

  return (
    <div data-tool-run className="min-w-0">
      <ActionButton
        intent="quiet"
        aria-expanded={open}
        aria-controls={open ? detailsId : undefined}
        className="tool-run-trigger"
        onClick={() => setOpen(!open)}
      >
        <List aria-hidden="true" className="size-3.5 shrink-0 text-subtle" />
        <span className="mr-auto text-left">Вызовы</span>
        <span className="rounded bg-raised px-1.5 font-mono text-[0.6875rem] tabular-nums">
          {tools.length}
        </span>
        {errors > 0 && <span className="text-[0.6875rem] text-danger">Ошибки: {errors}</span>}
        {running && <span className="text-[0.6875rem] text-subtle">Выполняются</span>}
        <ChevronDown
          aria-hidden="true"
          className={`size-3.5 shrink-0 text-subtle ${open ? "rotate-180" : ""}`}
        />
      </ActionButton>
      {open && (
        <div id={detailsId} className="mt-1 grid min-w-0 gap-1">
          {tools.map((entry) => (
            <ToolCard key={entry.id} entry={entry} />
          ))}
        </div>
      )}
    </div>
  );
}

function TurnResult({ entry }: { entry: SummaryEntry }) {
  return (
    <div className="flex items-center gap-2 py-1 font-mono text-[0.6875rem] text-subtle">
      <span aria-hidden="true" className="h-px flex-1 bg-edge" />
      <span className={entry.failed ? "text-danger" : undefined}>
        {entry.failed ? "Ошибка выполнения" : "Готово"} · {formatDuration(entry.durationMs)} ·{" "}
        {formatCost(entry.totalCostUsd)}
      </span>
      <span aria-hidden="true" className="h-px flex-1 bg-edge" />
    </div>
  );
}

export const WorkerDeckTranscript = memo(function WorkerDeckTranscript({
  chat,
  chatPath,
  interactiveDisabled,
  onInteractiveReply,
  onInteractiveCancel,
  onInteractiveClose,
  project,
  onOpenDocument,
  onOpenAudio,
  onOpenFile,
}: {
  chat?: ChatState;
  chatPath: string;
  interactiveDisabled: boolean;
  onInteractiveReply: (reply: InteractiveRequest) => Promise<void>;
  onInteractiveCancel: (
    request: import("@bestgen/interactive-chat/message").CancelInteractiveRequest,
  ) => Promise<void>;
  onInteractiveClose: (messageId: string) => Promise<void>;
  project: Pick<OpenProject, "projectId" | "revision" | "previewUrl" | "files" | "variant">;
  onOpenDocument: (field: BriefField) => void;
  onOpenAudio: (audio: ChatAudio) => void;
  onOpenFile: (file: string) => void;
}) {
  const rows = useMemo(() => groupTools(chat?.messages ?? []), [chat?.messages]);
  const messages = useMemo(
    () => chat?.messages.filter((entry): entry is ChatMessage => !("kind" in entry)) ?? [],
    [chat?.messages],
  );
  const subagentsByTurn = useMemo(() => {
    const groups = new Map<string, ChatSubagent[]>();
    for (const agent of chat?.subagents ?? []) {
      const current = groups.get(agent.turn);
      if (current) current.push(agent);
      else groups.set(agent.turn, [agent]);
    }
    return groups;
  }, [chat?.subagents]);
  const streamId = chat?.streamingText ? `stream:${messages.at(-1)?.id ?? ""}` : undefined;
  const reading = useChatReading(chatPath, Boolean(chat), messages, streamId);
  const remember = (id: string) => (element: HTMLDivElement | null) => {
    if (element) reading.rows.current.set(id, element);
    else reading.rows.current.delete(id);
  };

  function openProjectLink(event: MouseEvent<HTMLDivElement>) {
    if (event.button !== 0 || event.altKey || event.shiftKey) return;
    const link =
      event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[href]");
    if (!link || link.pathname.startsWith("/api/bestgen/")) return;

    const file = projectLinkPath(link.pathname);
    if (!file) return;
    const field = documentByPath.get("/" + file);
    const audio = /\.(mp3|wav)$/i.test(file);
    const listed = project.files.includes(file);
    if (link.origin !== window.location.origin) {
      // Desktop may reopen the chat on a different local port.
      if (
        !listed ||
        link.protocol !== "http:" ||
        !localStudioHosts.has(link.hostname) ||
        !localStudioHosts.has(window.location.hostname)
      )
        return;
    }
    const inBrowser = event.ctrlKey || event.metaKey;
    if (!field && !audio && !listed) return;

    event.preventDefault();
    event.stopPropagation();
    if (inBrowser) {
      window.open(
        projectFileUrl(project.previewUrl, file) + link.search + link.hash,
        "_blank",
        "noopener",
      );
    } else if (field) {
      onOpenDocument(field);
    } else if (audio) {
      onOpenAudio({ file, label: link.textContent?.trim() || "Аудиозапись" });
    } else {
      onOpenFile(file);
    }
  }

  return (
    <div data-slot="conversation" className="relative min-h-0 flex-1">
      <div
        ref={reading.viewport}
        role="log"
        aria-label="История чата"
        tabIndex={0}
        className="h-full overflow-y-auto overscroll-contain [scrollbar-gutter:stable]"
      >
        <div
          ref={reading.content}
          data-slot="conversation-content"
          className="mx-auto flex min-h-full w-full max-w-[var(--wd-transcript-max-width)] flex-col gap-4 py-4 pr-6 pl-4"
          onClickCapture={openProjectLink}
          onClick={(event) => {
            if (
              event.target instanceof Element &&
              !event.target.closest("a, button, input, textarea, label, [tabindex]")
            )
              reading.viewport.current?.focus({ preventScroll: true });
          }}
        >
          {chat && rows.length === 0 && !chat.running && (
            <div className="grid min-h-64 place-items-center px-5 text-center">
              <div className="max-w-56 space-y-2">
                <span className="mx-auto mb-3 grid size-11 place-items-center rounded-xl border border-edge bg-raised text-focus">
                  <MessageSquareText aria-hidden="true" className="size-5" />
                </span>
                <h3 className="font-semibold text-ink">Начните с задачи</h3>
                <p className="text-sm leading-5 text-subtle">
                  Опишите сцену, попросите изменить кадр или собрать видео с озвучкой.
                </p>
              </div>
            </div>
          )}
          {rows.map((entry) => {
            if ("tools" in entry) return <ToolRun key={entry.id} tools={entry.tools} />;
            if ("kind" in entry) return <TurnResult key={entry.id} entry={entry} />;
            if (entry.interactive)
              return (
                <div
                  key={entry.id}
                  ref={remember(entry.id)}
                  className="w-full max-w-[56rem] min-w-0"
                >
                  <InteractiveCard
                    id={entry.id}
                    message={entry.interactive}
                    disabled={interactiveDisabled}
                    onReply={onInteractiveReply}
                    chatPath={chatPath}
                    project={project}
                    variantName={project.variant?.name ?? "Основной"}
                    busy={Boolean(chat?.running)}
                    onCancel={onInteractiveCancel}
                    onClose={onInteractiveClose}
                    draftKey={interactiveDraftKey(
                      chatPath,
                      entry.turn,
                      entry.id,
                      entry.interactive,
                    )}
                  />
                </div>
              );
            return (
              <div key={entry.id} ref={remember(entry.id)}>
                <Message from={entry.role === "author" ? "user" : "assistant"}>
                  <MessageContent className="break-words" data-search-message={entry.id}>
                    {entry.role === "agent" ? (
                      <ChatAgentResponse text={entry.text} />
                    ) : (
                      <>
                        {entry.text && <div className="whitespace-pre-wrap">{entry.text}</div>}
                        <MessageAttachments message={entry} chatPath={chatPath} />
                      </>
                    )}
                  </MessageContent>
                  {entry.text && <CopyChatMessage text={entry.text} />}
                </Message>
                {entry.role === "author" && entry.turn && (
                  <SubagentStrip subagents={subagentsByTurn.get(entry.turn)} />
                )}
              </div>
            );
          })}
          {streamId && chat?.streamingText && (
            <div ref={remember(streamId)}>
              <Message from="assistant">
                <MessageContent data-search-message={streamId}>
                  <ChatAgentResponse streaming text={chat.streamingText} />
                </MessageContent>
              </Message>
            </div>
          )}
          {(!chat || (chat.running && !chat.permission && !chat.streamingText)) && (
            <Loader label={chat ? "Агент работает…" : "Подключаемся…"} />
          )}
        </div>
      </div>
      <ChatSearch content={reading.content} active={Boolean(chat)} jump={reading.jump} />
      <ChatNavigator
        messages={messages}
        activeRequest={reading.activeRequest}
        scrollbarWidth={reading.scrollbarWidth}
        jump={reading.jump}
      />
      <ChatReadingActions
        progress={reading.progress}
        unread={reading.unread}
        jump={(id) => {
          reading.viewport.current?.focus({ preventScroll: true });
          reading.jump(id);
        }}
        latest={() => {
          reading.viewport.current?.focus({ preventScroll: true });
          reading.latest();
        }}
      />
    </div>
  );
});

function MessageAttachments({ message, chatPath }: { message: ChatMessage; chatPath: string }) {
  if (!message.attachments?.length) {
    return message.attachmentNames?.length ? (
      <p className="mt-2 text-sm">Вложения: {message.attachmentNames.join(", ")}</p>
    ) : null;
  }
  const images: ChatImage[] = message.attachments.flatMap(({ name, imageId }) =>
    imageId
      ? [
          {
            name,
            id: imageId,
            src: `/api/bestgen${chatPath}/images/${encodeURIComponent(imageId)}`,
          },
        ]
      : [],
  );

  return (
    <ChatImageGallery images={images}>
      <ul aria-label="Вложения" className="mt-2 flex flex-wrap gap-2">
        {message.attachments.map(({ name, imageId }, index) => {
          const imageIndex = images.findIndex(({ id }) => id === imageId);
          const image = images[imageIndex];
          return (
            <li key={imageId ?? `${index}:${name}`} className="min-w-0 max-w-full">
              {image ? (
                <ChatImageTrigger
                  index={imageIndex}
                  className="group grid w-28 max-w-full gap-0 overflow-hidden rounded-lg border-edge bg-canvas p-0 text-left"
                >
                  <img
                    src={image.src}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="block h-20 w-full object-contain group-hover:bg-raised"
                  />
                  <span
                    title={name}
                    className="block min-w-0 truncate border-t border-edge px-1.5 py-1 text-[0.6875rem] font-normal text-subtle"
                  >
                    {name}
                  </span>
                </ChatImageTrigger>
              ) : (
                <span className="break-all text-xs text-subtle">{name}</span>
              )}
            </li>
          );
        })}
      </ul>
    </ChatImageGallery>
  );
}
