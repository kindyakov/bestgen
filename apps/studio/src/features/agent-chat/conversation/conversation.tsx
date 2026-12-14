import { ChatExportStatus, useChatExport } from "./chat-export";
import { ChatPublicationFields, useChatPublication } from "./chat-publication";
import type { ChatOperation } from "@bestgen/workerdeck/chat";
import { Input } from "@ui-sdk/react/input";
import { ChatActions, operations } from "../commands/chat-actions";
import { X } from "lucide-react";
import { ClearContextDialog } from "../engine/clear-context-dialog";
import { QuestionPrompt } from "../engine/question-prompt";
import { keepQuestionDraftFor } from "../engine/question-drafts";
import { isCompactDraft, useChatDrafts } from "../connection/draft-store";
import dynamic from "next/dynamic";
import { useDeferredValue, useEffect, useRef, useState, type RefObject } from "react";
import { chatStatus, ChatStatusIndicator } from "./chat-status";
import { ProjectFileDialog } from "@/features/projects/project-file-dialog";
import type { BriefField } from "@/shared/api/brief";
import { apiRequest } from "@/shared/api/request";
import type { OpenProject } from "@/shared/api/projects";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";
import type { Engine } from "../chat-header";
import { ChatAudioDialog, type ChatAudio } from "../chat-audio-dialog";
import { useChatConnection } from "../connection/use-chat-connection";
import { ConnectionNotice } from "../connection/connection-notice";
import type { Chat } from "../connection/chat-poll";
import { chatShortcuts } from "../commands/chat-shortcuts";
import { useChatOptions } from "./use-chat-options";

const WorkerDeckTranscript = dynamic(
  () => import("../worker-deck-transcript").then((module) => module.WorkerDeckTranscript),
  { ssr: false },
);
const WorkerDeckComposer = dynamic(
  () => import("../composer/worker-deck-chat").then((module) => module.WorkerDeckComposer),
  { ssr: false },
);

type Send =
  paths["/projects/{id}/chat/{engine}/send"]["post"]["requestBody"]["content"]["application/json"];
export type SceneFocus = { id: string; label: string; revision: string };

export function Conversation({
  dropTarget,
  project,
  scene,
  onClearScene,
  engine,
  statusSlot,
  onOpenDocument,
  onUpdated,
  onStartupPart,
}: {
  project: OpenProject;
  scene?: SceneFocus;
  onClearScene: (scene: SceneFocus) => void;
  engine: Engine;
  dropTarget: RefObject<HTMLElement | null>;
  statusSlot: HTMLDivElement | null;
  onOpenDocument: (field: BriefField) => void;
  onUpdated: (project: OpenProject) => void;
  onStartupPart: (part: "chat") => void;
}) {
  const path = `/projects/${project.projectId}/chat/${engine}`;
  const { data, offline, retry, checking, submit, compact, notice, replace } = useChatConnection(
    path,
    project.folder,
    onUpdated,
    onStartupPart,
  );
  const [confirmClear, setConfirmClear] = useState(false);
  const actionsTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (data && !offline) keepQuestionDraftFor(path, data.question?.id);
  }, [data, offline, path]);
  const sending = useChatDrafts((state) => state.drafts[path]?.sending);
  const pendingCompact = useChatDrafts((state) => {
    const draft = state.drafts[path];
    return Boolean(draft?.messageId && isCompactDraft(path, draft.text));
  });
  const canChangeContext =
    !offline && !data?.running && data?.available && data.messages.length > 0;
  const clearDisabled = sending || !canChangeContext;
  const transcript = useDeferredValue(data);
  const [audio, setAudio] = useState<ChatAudio>();
  const [file, setFile] = useState<string>();
  const options = useChatOptions(path, data, offline);
  const [operation, setOperation] = useState<ChatOperation>("edit");
  const narrate = operation === "narrate" || operation === "narrate-and-export";
  const [duration, setDuration] = useState("");
  const [error, setError] = useState("");
  const [commandFeedback, setCommandFeedback] = useState<{ path: string; text: string }>();
  const [compactingPath, setCompactingPath] = useState<string>();

  const publication = useChatPublication(setError);
  const [conflicts, setConflicts] = useState<string[]>();
  const running = data?.running ?? false;
  const compacting = (compactingPath === path || pendingCompact) && (sending || running);
  const videoExport = useChatExport(data?.exportId, setError);

  useEffect(() => {
    if (!compacting) setCompactingPath(undefined);
  }, [compacting]);

  async function send(text: string, files: File[], messageId: string) {
    setCommandFeedback(undefined);
    const { command, task, run } = shortcuts.resolve(text);
    if (run) {
      await run(messageId);
      return command === "compact" ? "wait-for-compaction" : "keep-files";
    }
    if (!data?.available) throw new Error("Агент недоступен. Черновик сохранён.");
    if (running) throw new Error("Дождитесь завершения текущего запроса. Черновик сохранён.");
    const action = operations.find(({ value }) => value === command);
    if (scene && scene.revision !== project.revision)
      throw new Error("Композиция изменилась. Выберите сцену заново.");
    if (scene && action) throw new Error("Уберите выбранную сцену, чтобы выполнить это действие.");
    const requestedOperation =
      scene || command === "review" ? "edit" : (action?.value ?? operation);
    const includesNarration =
      requestedOperation === "narrate" || requestedOperation === "narrate-and-export";
    const prompt = action
      ? task || action.description
      : command === "review"
        ? `Проведи ревью текущего проекта и перечисли найденные проблемы. Сохрани файлы проекта без правок.${task ? `\n\n${task}` : ""}`
        : text;
    const publishMaterial = !scene && command !== "review" && publication.enabled;
    const publish = publishMaterial ? publication.parameters() : undefined;
    if (
      includesNarration &&
      duration &&
      (!Number.isFinite(Number(duration)) || Number(duration) <= 0 || Number(duration) > 7200)
    ) {
      throw new Error("Укажите хронометраж больше 0 и не больше 7200 секунд.");
    }
    setError("");
    videoExport.clear();
    const parameters: Send = {
      messageId,
      text: prompt,
      operation: requestedOperation,
      ...(scene && { scene: { id: scene.id, revision: scene.revision } }),
      ...(options.modelOverride && { model: options.modelOverride }),
      ...(options.effortOverride !== undefined && { reasoningEffort: options.effortOverride }),
      ...(includesNarration && duration && { duration: Number(duration) }),
      ...(publish && { publish }),
    };
    let body: typeof parameters | FormData = parameters;
    if (files.length) {
      const form = new FormData();
      form.set("payload", JSON.stringify(parameters));
      for (const file of files) form.append("files", file);
      body = form;
    }
    await submit(body);
    if (scene) onClearScene(scene);
    setOperation("edit");
  }

  function updateContext(chat: Chat) {
    options.contextCleared(chat);
    setCommandFeedback(undefined);
    replace(chat);
  }

  async function act(action: "interrupt" | "permission" | "undo", body: object) {
    setError("");
    try {
      const response = await apiRequest<{ project?: OpenProject; conflicts?: string[] }>(
        `${path}/${action}`,
        "POST",
        body,
      );
      if (action === "undo") {
        setConflicts(response.conflicts);
        if (response.project) onUpdated(response.project);
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось выполнить действие.");
    }
  }

  const status = chatStatus(data, offline, Boolean(compacting));
  const shortcuts = chatShortcuts({
    codex: engine === "codex",
    running,
    scene: Boolean(scene),
    data,
    canClear: Boolean(canChangeContext && options.clearContext),
    canCompact: Boolean(!offline && !running && data?.available && options.compactContext),
    onHelp: (text) => setCommandFeedback({ path, text }),
    onStatus: () => setCommandFeedback({ path, text: status.describe(options) }),
    onContext: async (command, messageId) => {
      if (offline) throw new Error("Дождитесь восстановления связи с чатом.");
      if (running) throw new Error("Дождитесь завершения текущего запроса.");
      if (command === "clear") {
        if (!canChangeContext) throw new Error("В чате пока нет контекста Codex.");
        if (!options.clearContext) throw new Error("Очистка контекста сейчас недоступна.");
        setConfirmClear(true);
      } else {
        if (!options.compactContext) throw new Error("Сжатие контекста сейчас недоступно.");
        setCompactingPath(path);
        await compact(messageId);
      }
    },
    onStop: async () => {
      if (!data?.canInterrupt) throw new Error("Сейчас агент не выполняет запрос.");
      await act("interrupt", {});
    },
    onUndo: async () => {
      if (!data?.available) throw new Error("Агент недоступен. Черновик сохранён.");
      if (running) throw new Error("Дождитесь завершения текущего запроса. Черновик сохранён.");
      if (!data.undo) throw new Error("Нет правки агента для отмены.");
      await act("undo", { turn: data.undo, force: false });
    },
  });

  return (
    <>
      {statusSlot && <ChatStatusIndicator slot={statusSlot} status={status} />}
      <WorkerDeckTranscript
        key={path}
        chat={transcript}
        chatPath={path}
        interactiveDisabled={Boolean(offline || sending || !data?.available)}
        onInteractiveReply={async (reply) => {
          await submit(reply, "interactive");
        }}
        onInteractiveCancel={async (request) => {
          await submit(request, "interactive-cancel");
        }}
        onInteractiveClose={async (messageId) => {
          await submit({ messageId }, "interactive-close");
        }}
        project={project}
        onOpenDocument={onOpenDocument}
        onOpenAudio={setAudio}
        onOpenFile={setFile}
      />
      <ProjectFileDialog
        file={file}
        previewUrl={project.previewUrl}
        onClose={() => setFile(undefined)}
      />
      <ChatAudioDialog
        audio={audio}
        project={project}
        generating={running}
        onClose={() => setAudio(undefined)}
      />
      <ClearContextDialog
        open={confirmClear}
        path={path}
        disabled={clearDisabled}
        projectName={project.variant?.name ?? project.name}
        returnFocus={actionsTrigger}
        onCleared={updateContext}
        onClose={() => setConfirmClear(false)}
      />
      <div className="mx-auto max-h-[55%] w-full max-w-[var(--wd-transcript-max-width)] shrink-0 space-y-2 overflow-auto bg-panel px-2 pb-2">
        {data?.question && (
          <QuestionPrompt
            key={data.question.id}
            path={path}
            question={data.question}
            disabled={offline}
            onResolved={retry}
          />
        )}
        {data?.permission && (
          <div className="space-y-2 rounded-lg border border-edge bg-raised p-3 text-sm">
            <p className="font-medium">
              Агент запрашивает разрешение на действие «{data.permission.name}»
            </p>
            {data.permission.description && (
              <p className="text-subtle">{data.permission.description}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <ActionButton
                onClick={() => act("permission", { permission: data.permission?.id, allow: true })}
              >
                Разрешить
              </ActionButton>
              <ActionButton
                intent="quiet"
                onClick={() => act("permission", { permission: data.permission?.id, allow: false })}
              >
                Отклонить
              </ActionButton>
            </div>
          </div>
        )}
        {offline && <ConnectionNotice retry={retry} checking={checking} />}
        {!offline && (error || notice || data?.issue) && (
          <p
            role="alert"
            className="max-h-24 overflow-auto rounded-md bg-raised p-2 text-sm text-danger"
          >
            {error || notice || data?.issue}
          </p>
        )}
        {videoExport.result && <ChatExportStatus result={videoExport.result} />}
        {conflicts?.length ? (
          <div className="space-y-2 rounded-md border border-edge p-2 text-sm">
            <p>После правки агента изменились файлы {conflicts.join(", ")}.</p>
            <div className="flex flex-wrap gap-2">
              <ActionButton onClick={() => act("undo", { turn: data?.undo, force: true })}>
                Вернуть состояние до правки
              </ActionButton>
              <ActionButton intent="quiet" onClick={() => setConflicts(undefined)}>
                Оставить как есть
              </ActionButton>
            </div>
          </div>
        ) : null}
        {publication.enabled && !scene && <ChatPublicationFields fields={publication.fields} />}
        {operation !== "edit" && !scene && (
          <div className="flex items-center gap-2 px-1 text-xs">
            <span>{operations.find((item) => item.value === operation)?.label}</span>
            {narrate && (
              <Input
                type="number"
                min="1"
                max="7200"
                step="0.01"
                aria-label="Хронометраж, секунды"
                placeholder="Сек."
                value={duration}
                onValueChange={setDuration}
                className="w-19 rounded-md border border-edge bg-canvas px-2 py-1"
              />
            )}
            <ActionButton
              intent="quiet"
              className="size-7 px-0"
              aria-label="Убрать действие"
              onClick={() => setOperation("edit")}
            >
              <X className="size-3.5" />
            </ActionButton>
          </div>
        )}
        {scene && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-edge bg-raised px-2 py-1 text-xs">
            <p role="status" className="min-w-0 truncate" title={scene.label}>
              Сцена · {scene.label}
            </p>
            <ActionButton
              intent="quiet"
              className="size-7 min-h-7 shrink-0 px-0"
              aria-label="Убрать выбранную сцену"
              onClick={() => onClearScene(scene)}
            >
              <X aria-hidden className="size-3.5" />
            </ActionButton>
          </div>
        )}
        {data?.available && (
          <WorkerDeckComposer
            dropTarget={dropTarget}
            chatKey={path}
            focusRequest={scene}
            projectFiles={project.files}
            skills={options.skills}
            commands={shortcuts.suggestions}
            compacting={compacting}
            commandFeedback={commandFeedback?.path === path ? commandFeedback.text : undefined}
            actions={
              <ChatActions
                scene={Boolean(scene)}
                publish={publication.enabled}
                canUndo={Boolean(data.undo && !running)}
                clearContext={options.clearContext}
                clearDisabled={clearDisabled}
                triggerRef={actionsTrigger}
                onOperation={setOperation}
                onClear={() => setConfirmClear(true)}
                onPublish={() => void publication.toggle()}
                onUndo={() => void act("undo", { turn: data.undo, force: false })}
              />
            }
            running={Boolean(data.canInterrupt)}
            accepts={options.accepts}
            models={options.models}
            model={options.selectedModel}
            contextUsage={data.contextUsage ?? options.contextUsage}
            onModelChange={options.selectModel}
            efforts={options.efforts}
            effort={options.selectedEffort}
            onEffortChange={options.selectEffort}
            onSend={send}
            onInterrupt={() => void act("interrupt", {})}
          />
        )}
      </div>
    </>
  );
}
