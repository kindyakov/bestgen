"use client";

import type { ChatEntry, ChatState } from "@bestgen/workerdeck/chat";
import { chatFileLimit, chatFileProblem, chatUploadSize } from "@bestgen/workerdeck/attachments";
import {
  initialTranscriptState,
  type TranscriptItem,
  type UseAttachmentsResult,
} from "@workerdeck/react";
import { Composer, ModelSelect, Transcript, type ModelSelectProps } from "@workerdeck/ui";
import { MessageSquareText } from "lucide-react";
import { type ReactNode, useCallback, useState } from "react";
import { emptyDraft, useChatDrafts } from "./draft-store";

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
  chatKey,
  running,
  onSend,
  onInterrupt,
  accepts,
  models,
  model,
  onModelChange,
  actions,
}: {
  chatKey: string;
  running: boolean;
  onSend: (text: string, files: File[]) => Promise<void>;
  onInterrupt: () => void;
  accepts: string[];
  models: ModelSelectProps["models"];
  model?: string;
  onModelChange: (model: string) => void;
  actions: ReactNode;
}) {
  const draft = useChatDrafts((state) => state.drafts[chatKey] ?? emptyDraft);
  const update = useChatDrafts((state) => state.update);
  const { files: staged, version, sending } = draft;
  const saveText = useCallback(
    (text: string) =>
      update(chatKey, (current) =>
        current.version === version && !current.sending && current.text !== text
          ? { ...current, text }
          : current,
      ),
    [chatKey, update, version],
  );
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
        disabled: sending,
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
          update(chatKey, (current) => ({ ...current, files: combined }));
        },
        retry: () => undefined,
        remove: (key) =>
          update(chatKey, (current) =>
            current.sending
              ? current
              : { ...current, files: current.files.filter((item) => item.key !== key) },
          ),
        // Composer clears optimistically. Keep the staged files until Bestgen accepts the request.
        clear: () => undefined,
        error: attachmentError || undefined,
        dismissError: () => setAttachmentError(""),
      }
    : undefined;

  async function submit(text: string, ids: string[]) {
    const current = useChatDrafts.getState().drafts[chatKey] ?? emptyDraft;
    if (current.sending) return;
    const files = current.files.filter(({ key }) => ids.includes(key)).map(({ file }) => file);
    update(chatKey, (draft) => ({
      ...draft,
      text: draft.text.trim() === text ? draft.text : text,
      sending: true,
      error: undefined,
    }));
    try {
      await onSend(text, files);
      update(chatKey, (draft) => ({
        text: "",
        files: draft.files.filter(({ key }) => !ids.includes(key)),
        sending: false,
        version: draft.version + 1,
      }));
      setAttachmentError("");
    } catch (error) {
      update(chatKey, (draft) => ({
        ...draft,
        sending: false,
        version: draft.version + 1,
        error: error instanceof Error ? error.message : "Сбой отправки.",
      }));
    }
  }

  return (
    <>
      {draft.error && (
        <p role="alert" className="px-2 py-1 text-xs text-danger">
          {draft.error}
        </p>
      )}
      {sending && (
        <p role="status" className="px-2 py-1 text-xs text-subtle">
          Отправляем сообщение…
        </p>
      )}
      <Composer
        key={version}
        draft={{ initialText: draft.text, save: saveText, clear: () => undefined }}
        disabled={sending}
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
        onSend={(text, ids) => void submit(text, ids)}
        onInterrupt={onInterrupt}
      />
    </>
  );
}
