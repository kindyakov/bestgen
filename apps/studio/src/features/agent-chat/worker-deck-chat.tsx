"use client";

import { chatFileLimit, chatFileProblem, chatUploadSize } from "@bestgen/workerdeck/attachments";
import type { ChatContextUsage } from "@bestgen/workerdeck/chat";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import {
  EffortSelect,
  ModelSelect,
  PromptArea,
  commandTrigger,
  mentionTrigger,
  usePromptAreaState,
  type ModelSelectProps,
  type TriggerSuggestion,
} from "@workerdeck/ui";
import { ArrowUp, Paperclip, Square, X } from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { ActionButton } from "@/shared/ui/action-button";
import { ChatImageGallery, ChatImageTrigger } from "./chat-image-viewer";
import { emptyDraft, useChatDrafts } from "./draft-store";
import { useChatFileDrop } from "./use-chat-file-drop";

type ChatShortcut = { name: string; description?: string };

export function WorkerDeckComposer({
  chatKey,
  focusRequest,
  running,
  onSend,
  onInterrupt,
  accepts,
  models,
  model,
  contextUsage,
  onModelChange,
  efforts,
  effort,
  onEffortChange,
  actions,
  commands,
  projectFiles,
  skills,
  dropTarget,
}: {
  chatKey: string;
  focusRequest?: { id: string };
  running: boolean;
  onSend: (text: string, files: File[], messageId: string) => Promise<"keep-files" | void>;
  onInterrupt: () => void;
  accepts: string[];
  models: ModelSelectProps["models"];
  model?: string;
  contextUsage?: ChatContextUsage;
  onModelChange: (model: string) => void;
  efforts: string[];
  effort?: string;
  onEffortChange: (effort: string | null) => void;
  actions: ReactNode;
  commands: readonly ChatShortcut[];
  projectFiles: readonly string[];
  skills: readonly ChatShortcut[];
  dropTarget: RefObject<HTMLElement | null>;
}) {
  const composer = useRef<HTMLDivElement>(null);
  const draft = useChatDrafts((state) => state.drafts[chatKey] ?? emptyDraft);
  const update = useChatDrafts((state) => state.update);
  const { files: staged, version, sending } = draft;
  useEffect(() => {
    if (focusRequest && !sending)
      composer.current?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus();
  }, [focusRequest, sending]);
  const saveText = useCallback(
    (text: string) =>
      update(chatKey, (current) =>
        current.version === version && !current.sending && current.text !== text
          ? { ...current, text, messageId: undefined }
          : current,
      ),
    [chatKey, update, version],
  );
  const [attachmentError, setAttachmentError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<Array<{ id: string; name: string; src: string }>>([]);

  useEffect(() => {
    const next = staged
      .filter(({ file }) => file.type.startsWith("image/"))
      .map(({ key, file }) => ({
        id: key,
        name: file.name,
        src: URL.createObjectURL(file),
      }));
    setImages(next);
    return () => next.forEach(({ src }) => URL.revokeObjectURL(src));
  }, [staged]);

  const addFiles = useCallback(
    (incoming: Iterable<File>) => {
      const current = useChatDrafts.getState().drafts[chatKey] ?? emptyDraft;
      if (current.sending || !accepts.length) return;
      const combined = [...current.files];
      let totalSize = combined.reduce((size, { file }) => size + file.size, 0);
      const rejected: string[] = [];
      for (const file of incoming) {
        const problem = chatFileProblem(file);
        if (problem || !accepts.includes(file.type)) {
          rejected.push(
            `${file.name}: ${problem ?? "Этот агент не поддерживает формат вложения."}`,
          );
        } else if (
          combined.some(
            ({ file: existing }) =>
              existing.name === file.name &&
              existing.size === file.size &&
              existing.type === file.type &&
              existing.lastModified === file.lastModified,
          )
        ) {
          rejected.push(`${file.name}: этот файл уже прикреплён.`);
        } else if (combined.length >= chatFileLimit || totalSize + file.size > chatUploadSize) {
          rejected.push(`${file.name}: можно приложить до пяти файлов общим размером до 20 МБ.`);
        } else {
          combined.push({ key: crypto.randomUUID(), file });
          totalSize += file.size;
        }
      }
      setAttachmentError(rejected.join(" "));
      update(chatKey, (draft) => ({
        ...draft,
        files: combined,
        messageId: combined.length === draft.files.length ? draft.messageId : undefined,
      }));
    },
    [accepts, chatKey, update],
  );

  const dragging = useChatFileDrop(dropTarget, accepts.length > 0 && !sending, addFiles);

  async function submit(text: string) {
    const current = useChatDrafts.getState().drafts[chatKey] ?? emptyDraft;
    if (current.sending) return;
    const files = current.files.map(({ file }) => file);
    const messageId = current.messageId ?? crypto.randomUUID();
    update(chatKey, (draft) => ({
      ...draft,
      messageId,
      text: draft.text.trim() === text ? draft.text : text,
      sending: true,
      error: undefined,
    }));
    try {
      const result = await onSend(text, files, messageId);
      update(chatKey, (draft) => ({
        text: "",
        files: result === "keep-files" ? draft.files : [],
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

  const triggers = useMemo(() => {
    function search(query: string, suggestions: TriggerSuggestion[]) {
      const term = query.toLowerCase();
      const matches = suggestions.filter(
        ({ value, description }) =>
          value.toLowerCase().includes(term) || description?.toLowerCase().includes(term),
      );
      return matches
        .sort(
          (left, right) =>
            Number(right.value.toLowerCase().startsWith(term)) -
            Number(left.value.toLowerCase().startsWith(term)),
        )
        .slice(0, 12);
    }
    return [
      commandTrigger({
        position: "start",
        accessibilityLabel: "Команды чата",
        emptyMessage: "Команды не найдены",
        onSearch: (query) =>
          search(
            query,
            commands.map(({ name, description }) => ({
              value: name,
              label: `/${name}`,
              description,
            })),
          ),
        insertAsText: ({ value }) => `/${value} `,
      }),
      mentionTrigger({
        accessibilityLabel: "Файлы проекта",
        emptyMessage: "Файлы не найдены",
        onSearch: (query) =>
          search(
            query,
            projectFiles.map((file) => ({ value: file, label: file })),
          ),
        insertAsText: ({ value }) => `@${/[\s"\\]/.test(value) ? JSON.stringify(value) : value} `,
      }),
      mentionTrigger({
        char: "$",
        accessibilityLabel: "Навыки агента",
        emptyMessage: "Навыки не найдены",
        onSearch: (query) =>
          search(
            query,
            skills.map(({ name, description }) => ({
              value: name,
              label: `$${name}`,
              description,
            })),
          ),
        insertAsText: ({ value }) => `$${value} `,
      }),
    ];
  }, [commands, projectFiles, skills]);

  return (
    <>
      {dragging &&
        dropTarget.current &&
        createPortal(
          <div className="pointer-events-none absolute inset-0 z-40 grid place-items-center rounded-lg border-2 border-dashed border-focus bg-panel/90 text-sm font-medium text-ink">
            Отпустите файлы, чтобы прикрепить их
          </div>,
          dropTarget.current,
        )}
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
      {attachmentError && (
        <p role="alert" className="px-2 py-1 text-xs text-danger">
          {attachmentError}
        </p>
      )}
      <div
        ref={composer}
        data-slot="composer"
        className="rounded-xl border border-edge bg-canvas shadow-sm transition-colors focus-within:border-focus/70 focus-within:ring-2 focus-within:ring-focus/10"
      >
        {staged.length > 0 && (
          <ChatImageGallery images={images}>
            <ul className="flex flex-wrap gap-1 px-2 pt-2">
              {staged.map(({ key, file }) => (
                <li
                  key={key}
                  className="flex max-w-full items-center gap-1 rounded bg-raised pl-2 text-xs"
                >
                  {images.some((image) => image.id === key) ? (
                    <ChatImageTrigger
                      index={images.findIndex((image) => image.id === key)}
                      className="truncate text-left hover:underline"
                    >
                      {file.name}
                    </ChatImageTrigger>
                  ) : (
                    <span className="truncate">{file.name}</span>
                  )}
                  <ActionButton
                    intent="quiet"
                    aria-label={`Убрать вложение ${file.name}`}
                    disabled={sending}
                    className="size-6 min-h-6 shrink-0 px-0"
                    onClick={() =>
                      update(chatKey, (current) => ({
                        ...current,
                        files: current.files.filter((item) => item.key !== key),
                        messageId: undefined,
                      }))
                    }
                  >
                    <X aria-hidden className="size-3" />
                  </ActionButton>
                </li>
              ))}
            </ul>
          </ChatImageGallery>
        )}
        <ComposerEntry
          key={`${chatKey}:${version}`}
          initialText={draft.text}
          saveText={saveText}
          triggers={triggers}
          sending={sending}
          running={running}
          hasFiles={staged.length > 0}
          onSubmit={(text) => void submit(text)}
          onInterrupt={onInterrupt}
          onImagePaste={accepts.length ? (file) => addFiles([file]) : undefined}
        >
          <div className="bestgen-chat-controls flex min-w-0 flex-wrap items-center gap-1">
            {accepts.length > 0 && (
              <>
                <input
                  ref={fileInput}
                  type="file"
                  hidden
                  multiple
                  accept={accepts.join(",")}
                  onChange={(event) => {
                    if (event.target.files) addFiles(event.target.files);
                    event.target.value = "";
                  }}
                />
                <ActionButton
                  intent="quiet"
                  aria-label="Прикрепить файлы"
                  title="Прикрепить файлы"
                  disabled={sending}
                  className="size-8 min-h-8 px-0"
                  onClick={() => fileInput.current?.click()}
                >
                  <Paperclip aria-hidden className="size-4" />
                </ActionButton>
              </>
            )}
            {actions}
            <div className="chat-model flex min-w-0 items-center gap-1">
              {models.length > 0 && (
                <ModelSelect
                  models={models.map((option) => ({
                    ...option,
                    // Bestgen sends model IDs, so WorkerDeck should not match by family.
                    resolvedModel: option.resolvedModel ?? option.value,
                  }))}
                  model={model}
                  onModelChange={onModelChange}
                />
              )}
              {contextUsage && (!contextUsage.model || !model || contextUsage.model === model) && (
                <ContextIndicator usage={contextUsage} />
              )}
            </div>
            {efforts.length > 0 && (
              <EffortSelect
                efforts={efforts}
                effort={effort}
                onEffortChange={(value) => onEffortChange(value ?? null)}
                className="shrink-0"
              />
            )}
          </div>
        </ComposerEntry>
      </div>
    </>
  );
}

const tokenCount = new Intl.NumberFormat("ru");

function ContextIndicator({ usage }: { usage: ChatContextUsage }) {
  const percent = Math.round((usage.totalTokens / usage.maxTokens) * 100);
  const detail = `Контекст: ${tokenCount.format(usage.totalTokens)} из ${tokenCount.format(usage.maxTokens)} токенов`;
  return (
    <Tooltip delay={250}>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            role="meter"
            aria-label="Заполненность контекста"
            aria-valuemin={0}
            aria-valuemax={usage.maxTokens}
            aria-valuenow={Math.min(usage.totalTokens, usage.maxTokens)}
            aria-valuetext={detail}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-edge px-1.5 font-mono text-[0.6875rem] tabular-nums text-subtle focus-visible:outline-2 focus-visible:outline-focus"
          />
        }
      >
        <span
          aria-hidden="true"
          className="grid size-3.5 shrink-0 place-items-center rounded-full"
          style={{
            background: `conic-gradient(var(--bestgen-focus) ${Math.min(percent, 100)}%, var(--bestgen-edge) 0)`,
          }}
        >
          <span className="size-2.5 rounded-full bg-panel" />
        </span>
        <span>{percent}%</span>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        sideOffset={6}
        className="z-50 rounded-md border border-edge bg-raised px-2.5 py-1.5 text-xs text-ink shadow-lg"
      >
        {detail}
      </TooltipContent>
    </Tooltip>
  );
}

function ComposerEntry({
  initialText,
  saveText,
  triggers,
  sending,
  running,
  hasFiles,
  onSubmit,
  onInterrupt,
  onImagePaste,
  children,
}: {
  initialText: string;
  saveText: (text: string) => void;
  triggers: React.ComponentProps<typeof PromptArea>["triggers"];
  sending: boolean;
  running: boolean;
  hasFiles: boolean;
  onSubmit: (text: string) => void;
  onInterrupt: () => void;
  onImagePaste?: (file: File) => void;
  children: ReactNode;
}) {
  const [shortcutsVisible, setShortcutsVisible] = useState(false);
  const { bind, plainText, isEmpty } = usePromptAreaState({
    initialValue: initialText ? [{ type: "text", text: initialText }] : [],
  });
  useEffect(() => saveText(plainText), [plainText, saveText]);
  const canSend = !sending && (!isEmpty || hasFiles);
  const interrupt = running && !canSend && !sending;
  function submit() {
    if (canSend) onSubmit(plainText.trim());
  }
  return (
    <>
      <PromptArea
        {...bind}
        triggers={triggers}
        markdown={false}
        normalizeBullets={false}
        disabled={sending}
        placeholder="Напишите задачу агенту…"
        aria-label="Сообщение агенту"
        minHeight={28}
        maxHeight={192}
        onSubmit={submit}
        onEscape={shortcutsVisible ? () => setShortcutsVisible(false) : undefined}
        onKeyDown={(event) => {
          if (event.key === "?" && isEmpty && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
            setShortcutsVisible(true);
          } else if (shortcutsVisible) {
            setShortcutsVisible(false);
          }
        }}
        onImagePaste={onImagePaste}
        className="px-3 pt-2.5 text-sm text-ink"
      />
      {shortcutsVisible && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 px-3 py-1 text-xs text-subtle">
          <span>
            <kbd className="text-ink">/</kbd> команды
          </span>
          <span>
            <kbd className="text-ink">@</kbd> файлы проекта
          </span>
          <span>
            <kbd className="text-ink">$</kbd> навыки
          </span>
        </div>
      )}
      <div className="chat-toolbar mx-2 mt-1 flex items-center justify-between gap-2 border-t border-edge/60 py-1.5">
        {children}
        <ActionButton
          intent={interrupt ? "secondary" : "primary"}
          aria-label={interrupt ? "Остановить агента" : "Отправить"}
          className="size-8 min-h-8 shrink-0 rounded-full px-0"
          disabled={!interrupt && !canSend}
          onClick={interrupt ? onInterrupt : submit}
        >
          {interrupt ? (
            <Square aria-hidden className="size-3" />
          ) : (
            <ArrowUp aria-hidden className="size-4" />
          )}
        </ActionButton>
      </div>
    </>
  );
}
