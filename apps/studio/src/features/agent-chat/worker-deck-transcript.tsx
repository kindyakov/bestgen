"use client";

import type { ChatEntry, ChatState } from "@bestgen/workerdeck/chat";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
  Loader,
  Message,
  MessageContent,
  Response,
  ToolCallCard,
  formatCost,
  formatDuration,
  type ToolCallItem,
} from "@workerdeck/ui";
import { ChevronDown, List, MessageSquareText, X } from "lucide-react";
import { memo, type MouseEvent, useId, useMemo, useState } from "react";
import type { BriefField } from "@/shared/api/brief";
import { projectFileUrl, type OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import type { ChatAudio } from "./chat-audio-dialog";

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
  project,
  onOpenDocument,
  onOpenAudio,
  onOpenFile,
}: {
  chat?: ChatState;
  chatPath: string;
  project: Pick<OpenProject, "previewUrl" | "files">;
  onOpenDocument: (field: BriefField) => void;
  onOpenAudio: (audio: ChatAudio) => void;
  onOpenFile: (file: string) => void;
}) {
  const rows = useMemo(() => groupTools(chat?.messages ?? []), [chat?.messages]);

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
    <Conversation className="min-h-0 flex-1 overscroll-contain">
      <ConversationContent onClickCapture={openProjectLink}>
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
          return (
            <Message key={entry.id} from={entry.role === "author" ? "user" : "assistant"}>
              <MessageContent className="break-words">
                {entry.role === "agent" ? (
                  <Response>{entry.text}</Response>
                ) : (
                  <>
                    {entry.text && <div className="whitespace-pre-wrap">{entry.text}</div>}
                    {entry.attachments?.length ? (
                      <ul aria-label="Вложения" className="mt-2 flex flex-wrap gap-2">
                        {entry.attachments.map(({ name, imageId }, index) => (
                          <li key={imageId ?? `${index}:${name}`} className="min-w-0 max-w-full">
                            {imageId ? (
                              <ChatImage
                                name={name}
                                src={`/api/bestgen${chatPath}/images/${imageId}`}
                              />
                            ) : (
                              <span className="break-all text-xs text-subtle">{name}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : entry.attachmentNames?.length ? (
                      <p className="mt-2 text-sm">Вложения: {entry.attachmentNames.join(", ")}</p>
                    ) : null}
                  </>
                )}
              </MessageContent>
            </Message>
          );
        })}
        {chat?.streamingText && (
          <Message from="assistant">
            <MessageContent>
              <Response streaming>{chat.streamingText}</Response>
            </MessageContent>
          </Message>
        )}
        {(!chat || (chat.running && !chat.permission && !chat.streamingText)) && (
          <Loader label={chat ? "Агент работает…" : "Подключаемся…"} />
        )}
      </ConversationContent>
      <ConversationScrollButton />
    </Conversation>
  );
});

function ChatImage({ name, src }: { name: string; src: string }) {
  return (
    <Dialog>
      <DialogTrigger
        aria-label={`Открыть изображение ${name}`}
        render={
          <ActionButton
            intent="quiet"
            className="group grid w-28 max-w-full gap-0 overflow-hidden rounded-lg border-edge bg-canvas p-0 text-left"
          />
        }
      >
        <img
          src={src}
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
      </DialogTrigger>
      <DialogContent
        data-studio-overlay
        className="fixed inset-0 z-50 m-auto h-fit max-h-[90svh] w-fit max-w-[calc(100vw-1.5rem)] transform-none overflow-auto rounded-xl border border-edge bg-panel p-0 text-ink shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-edge px-3 py-2">
          <DialogTitle className="min-w-0 truncate text-sm font-semibold">{name}</DialogTitle>
          <DialogClose
            aria-label="Закрыть изображение"
            render={<ActionButton intent="quiet" className="size-8 min-h-8 shrink-0 px-0" />}
          >
            <X aria-hidden="true" className="size-4" />
          </DialogClose>
        </header>
        <img src={src} alt={name} className="block max-h-[75svh] max-w-full object-contain" />
      </DialogContent>
    </Dialog>
  );
}
