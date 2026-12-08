"use client";

import type { ChatEntry, ChatState } from "@bestgen/workerdeck/chat";
import { chatFileLimit, chatFileProblem, chatUploadSize } from "@bestgen/workerdeck/attachments";
import {
  initialTranscriptState,
  type TranscriptItem,
  type UseAttachmentsResult,
} from "@workerdeck/react";
import {
  Composer,
  ModelSelect,
  Transcript,
  type ComposerHandle,
  type ModelSelectProps,
} from "@workerdeck/ui";
import { MessageSquareText } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

function transcriptItem(entry: ChatEntry): TranscriptItem {
  if ("role" in entry) {
    if (entry.role === "author")
      return {
        id: entry.id,
        kind: "user",
        text: entry.attachmentNames?.length
          ? [entry.text, `Вложения: ${entry.attachmentNames.join(", ")}`]
              .filter(Boolean)
              .join("\n\n")
          : entry.text,
      };
    return {
      id: entry.id,
      kind: "assistant_text",
      text: entry.text,
      streaming: false,
      parentToolUseId: null,
    };
  }
  if (entry.kind === "tool") {
    return {
      id: entry.id,
      kind: "tool_call",
      name: entry.name,
      status: entry.status,
      input: null,
      parentToolUseId: null,
    };
  }
  return {
    id: entry.id,
    kind: "turn_result",
    subtype: entry.failed ? "error_during_execution" : "success",
    isError: entry.failed,
    durationMs: entry.durationMs,
    totalCostUsd: entry.totalCostUsd,
  };
}

export function WorkerDeckTranscript({ chat }: { chat?: ChatState }) {
  return (
    <Transcript
      className="min-h-0 flex-1"
      state={{
        ...initialTranscriptState,
        status: !chat
          ? "starting"
          : chat.permission
            ? "awaiting_approval"
            : chat.running
              ? "running"
              : "idle",
        items: [
          ...(chat?.messages.map(transcriptItem) ?? []),
          ...(chat?.streamingText
            ? [
                {
                  kind: "assistant_text" as const,
                  id: "streaming-reply",
                  text: chat.streamingText,
                  streaming: true,
                  parentToolUseId: null,
                },
              ]
            : []),
        ],
      }}
      affordances={false}
      emptyState={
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
      }
    />
  );
}

export function WorkerDeckComposer({
  running,
  onSend,
  onInterrupt,
  accepts,
  models,
  model,
  onModelChange,
  actions,
}: {
  running: boolean;
  onSend: (text: string, files: File[]) => Promise<boolean>;
  onInterrupt: () => void;
  accepts: string[];
  models: ModelSelectProps["models"];
  model?: string;
  onModelChange: (model: string) => void;
  actions: ReactNode;
}) {
  const composer = useRef<ComposerHandle>(null);
  const [staged, setStaged] = useState<Array<{ key: string; file: File }>>([]);
  const [attachmentError, setAttachmentError] = useState("");
  const attachments: UseAttachmentsResult | undefined = accepts.length
    ? {
        items: staged.map(({ key, file }) => ({
          key,
          id: key,
          name: file.name,
          mediaType: file.type,
          bytes: file.size,
          status: "ready",
        })),
        readyIds: staged.map(({ key }) => key),
        uploading: false,
        hasFailure: false,
        accept: accepts.join(","),
        disabled: false,
        add: (incoming) => {
          const files = Array.from(incoming);
          const invalid = files
            .map(
              (file) =>
                chatFileProblem(file) ??
                (!accepts.includes(file.type)
                  ? "Этот агент не поддерживает формат вложения."
                  : undefined),
            )
            .find(Boolean);
          if (invalid) {
            setAttachmentError(invalid);
            return;
          }
          const combined = [
            ...staged,
            ...files.map((file) => ({ key: crypto.randomUUID(), file })),
          ];
          if (
            combined.length > chatFileLimit ||
            combined.reduce((size, { file }) => size + file.size, 0) > chatUploadSize
          ) {
            setAttachmentError("Можно приложить до пяти файлов общим размером до 20 МБ.");
            return;
          }
          setAttachmentError("");
          setStaged(combined);
        },
        retry: () => undefined,
        remove: (key) => setStaged((current) => current.filter((item) => item.key !== key)),
        // Composer clears optimistically. Keep the staged files until Bestgen accepts the request.
        clear: () => undefined,
        error: attachmentError || undefined,
        dismissError: () => setAttachmentError(""),
      }
    : undefined;

  return (
    <Composer
      ref={composer}
      placeholder="Напишите задачу агенту…"
      busy={running}
      affordances={false}
      attachments={attachments}
      toolbar={
        <>
          {actions}
          {models.length > 0 && (
            <ModelSelect models={models} model={model} onModelChange={onModelChange} />
          )}
        </>
      }
      onSend={async (text, ids) => {
        const files = staged.filter(({ key }) => ids.includes(key)).map(({ file }) => file);
        if (await onSend(text, files)) {
          setStaged((items) => items.filter(({ key }) => !ids.includes(key)));
          setAttachmentError("");
        } else if (text) composer.current?.insertText(text);
      }}
      onInterrupt={onInterrupt}
    />
  );
}
