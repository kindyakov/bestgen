"use client";

import "./chat-toolbar.css";

import type { ChatOperation } from "@bestgen/workerdeck/chat";
import { Input } from "@ui-sdk/react/input";
import { ChatActions, operations } from "./chat-actions";
import { Download, X } from "lucide-react";
import { ClearContextDialog } from "./engine/clear-context-dialog";
import { QuestionPrompt } from "./engine/question-prompt";
import { keepQuestionDraftFor } from "./engine/question-drafts";
import { useChatDrafts } from "./draft-store";
import dynamic from "next/dynamic";
import { useDeferredValue, useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ProjectFileDialog } from "@/features/projects/project-file-dialog";
import type { BriefField } from "@/shared/api/brief";
import { apiRequest } from "@/shared/api/request";
import { exportStatus, type ExportState } from "@/shared/api/exports";
import type { OpenProject } from "@/shared/api/projects";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";
import { StudioSelect } from "@/shared/ui/studio-select";
import { ChatHeader, useExpandedChat, type Engine } from "./chat-header";
import { ChatAudioDialog, type ChatAudio } from "./chat-audio-dialog";
import { useChatConnection } from "./use-chat-connection";
import { ConnectionNotice } from "./connection-notice";

const WorkerDeckTranscript = dynamic(
  () => import("./worker-deck-transcript").then((module) => module.WorkerDeckTranscript),
  { ssr: false },
);
const WorkerDeckComposer = dynamic(
  () => import("./worker-deck-chat").then((module) => module.WorkerDeckComposer),
  { ssr: false },
);

const materialKinds = [
  { value: "style", label: "Стиль" },
  { value: "image", label: "Изображение" },
  { value: "audio", label: "Аудио" },
  { value: "settings", label: "Настройки" },
] as const;

type MaterialKind = (typeof materialKinds)[number]["value"];
type ChatOptions =
  paths["/projects/{id}/chat/{engine}/options"]["get"]["responses"][200]["content"]["application/json"];
type Send =
  paths["/projects/{id}/chat/{engine}/send"]["post"]["requestBody"]["content"]["application/json"];
const noOptions: ChatOptions = { models: [], accepts: [], reasoningEfforts: [], skills: [] };
const fieldClass =
  "min-h-9 w-full rounded-md border border-edge bg-canvas px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-focus";

export type SceneFocus = { id: string; label: string; revision: string };

export function ChatPanel({
  project,
  scene,
  onClearScene,
  onOpenDocument,
  onUpdated,
  onStartupPart,
}: {
  project: OpenProject;
  scene?: SceneFocus;
  onClearScene: (scene: SceneFocus) => void;
  onOpenDocument: (field: BriefField) => void;
  onUpdated: (project: OpenProject) => void;
  onStartupPart: (part: "chat") => void;
}) {
  const [engine, setEngine] = useState<Engine>("codex");
  const dropTarget = useRef<HTMLElement>(null);
  const display = useExpandedChat(dropTarget);
  const [statusSlot, setStatusSlot] = useState<HTMLDivElement | null>(null);
  return (
    <aside
      ref={dropTarget}
      data-agent-chat=""
      className={`bestgen-chat wd-root flex min-w-0 flex-col overflow-hidden bg-panel ${display.expanded ? "fixed inset-0 z-30" : "relative h-[min(47rem,calc(100svh-8.5rem))] min-h-[28rem] rounded-xl border border-edge md:col-span-2 lg:col-span-1 lg:h-full lg:min-h-0"}`}
      aria-label="Чат с агентом"
    >
      <ChatHeader
        {...display}
        engine={engine}
        onEngine={setEngine}
        onOpenDocument={onOpenDocument}
        statusSlot={setStatusSlot}
      />
      <Conversation
        dropTarget={dropTarget}
        key={engine}
        project={project}
        scene={scene}
        onClearScene={onClearScene}
        engine={engine}
        statusSlot={statusSlot}
        onOpenDocument={onOpenDocument}
        onUpdated={onUpdated}
        onStartupPart={onStartupPart}
      />
    </aside>
  );
}

function Conversation({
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
  const { data, offline, retry, checking, submit, notice, replace } = useChatConnection(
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
  const clearDisabled = Boolean(
    offline || sending || data?.running || !data?.available || !data.messages.length,
  );
  const transcript = useDeferredValue(data);
  const [audio, setAudio] = useState<ChatAudio>();
  const [file, setFile] = useState<string>();
  const [options, setOptions] = useState<ChatOptions>(noOptions);
  const [model, setModel] = useState<string>();
  const [effort, setEffort] = useState<string | null>();
  const selectedModel = model ?? options.model;
  const effortsFor = (value?: string) =>
    options.models.find((item) => item.value === value)?.reasoningEfforts ??
    options.reasoningEfforts;
  const efforts = effortsFor(selectedModel);
  const selectedEffort = effort === undefined ? options.reasoningEffort : effort;
  const [operation, setOperation] = useState<ChatOperation>("edit");
  const narrate = operation === "narrate" || operation === "narrate-and-export";
  const [duration, setDuration] = useState("");
  const [exportJob, setExportJob] = useState<ExportState>();
  const [error, setError] = useState("");

  const [conflicts, setConflicts] = useState<string[]>();
  const [publish, setPublish] = useState(false);
  const [material, setMaterial] = useState("");
  const [collectionId, setCollectionId] = useState("");
  const [library, setLibrary] = useState("");
  const [materialKind, setMaterialKind] = useState<MaterialKind>("style");
  const [replaceId, setReplaceId] = useState("");
  const [libraryOptions, setLibraryOptions] = useState<
    Array<{ id: string; name: string; assets: Array<{ id: string; filename: string }> }>
  >([]);

  const running = data?.running ?? false;
  const exportId = data?.exportId;
  const result = exportJob?.id === exportId ? exportJob : undefined;

  useEffect(() => {
    if (!data?.available) return;
    let active = true;
    void apiRequest<ChatOptions>(`${path}/options`)
      .then((value) => {
        if (active) setOptions(value);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [path, data?.available]);

  useEffect(() => {
    if (!exportId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refreshExport(id: string) {
      try {
        const job = await exportStatus(id);
        if (!active) return;
        setExportJob(job);
        if (job.status === "queued" || job.status === "running")
          timer = setTimeout(() => void refreshExport(id), 750);
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : "Сбой экспорта.");
      }
    }
    void refreshExport(exportId);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [exportId]);

  async function send(text: string, files: File[], messageId: string) {
    const shortcut = /^\/([a-z-]+)(?:\s+([\s\S]*))?$/i.exec(text.trim());
    const command = shortcut?.[1]?.toLowerCase();
    const task = shortcut?.[2]?.trim();
    if (command === "stop" && !task) {
      if (!data?.canInterrupt) throw new Error("Сейчас агент не выполняет запрос.");
      await act("interrupt", {});
      return "keep-files";
    }
    if (!data?.available) throw new Error("Агент недоступен. Черновик сохранён.");
    if (running) throw new Error("Дождитесь завершения текущего запроса. Черновик сохранён.");
    if (command === "undo" && !task) {
      if (!data.undo) throw new Error("Нет правки агента для отмены.");
      await act("undo", { turn: data.undo, force: false });
      return "keep-files";
    }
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
    const publishMaterial = !scene && command !== "review" && publish;
    if (publishMaterial && (!library || !collectionId || !material.trim())) {
      throw new Error("Выберите коллекцию и укажите файл для публикации.");
    }
    if (
      includesNarration &&
      duration &&
      (!Number.isFinite(Number(duration)) || Number(duration) <= 0 || Number(duration) > 7200)
    ) {
      throw new Error("Укажите хронометраж больше 0 и не больше 7200 секунд.");
    }
    setError("");
    setExportJob(undefined);
    const parameters: Send = {
      messageId,
      text: prompt,
      operation: requestedOperation,
      ...(scene && { scene: { id: scene.id, revision: scene.revision } }),
      ...(model && { model }),
      ...(effort !== undefined && { reasoningEffort: effort }),
      ...(includesNarration && duration && { duration: Number(duration) }),
      ...(publishMaterial && {
        publish: {
          folder: library,
          collectionId,
          file: material.trim(),
          kind: materialKind,
          ...(replaceId && { replaceId }),
        },
      }),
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

  async function togglePublish() {
    setPublish(!publish);
    if (publish) return;
    const folder = localStorage.getItem("bestgen.library");
    if (!folder) return;
    setLibrary(folder);
    try {
      const value = await apiRequest<{ collections: typeof libraryOptions }>(
        "/library/open",
        "POST",
        { folder },
      );
      setLibraryOptions(value.collections);
      setCollectionId(value.collections[0]?.id ?? "");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Сбой загрузки коллекций.");
    }
  }

  const status = offline
    ? "Восстанавливаем связь"
    : !data
      ? "Подключаемся"
      : !data.available
        ? "Агент недоступен"
        : data.question
          ? "Нужен ответ"
          : data.permission
            ? "Нужно разрешение"
            : running
              ? "Агент работает"
              : "Готов к работе";

  return (
    <>
      {statusSlot &&
        createPortal(
          <div
            className="flex items-center gap-1.5 text-xs text-subtle"
            role="status"
            title={status}
          >
            <span
              aria-hidden="true"
              className={`size-1.5 shrink-0 rounded-full ${offline ? "bg-[var(--connection-accent)] motion-safe:animate-pulse" : running ? "bg-focus motion-safe:animate-pulse" : data?.available ? "bg-success" : "bg-subtle"}`}
            />
            <span className="sr-only @[21rem]:not-sr-only">{status}</span>
          </div>,
          statusSlot,
        )}
      <WorkerDeckTranscript
        key={path}
        chat={transcript}
        chatPath={path}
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
        onCleared={(chat) => {
          replace(chat);
          setOptions((previous) => ({ ...previous, contextUsage: chat.contextUsage }));
        }}
        onClose={() => setConfirmClear(false)}
      />
      <div className="max-h-[55%] shrink-0 space-y-2 overflow-auto bg-panel px-2 pb-2">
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
        {result?.downloadUrl && (
          <a
            className="inline-flex items-center gap-2 rounded-md bg-action px-3 py-2 text-sm font-semibold text-on-action hover:bg-action-hover focus-visible:outline-2 focus-visible:outline-focus"
            href={result.downloadUrl}
            download
          >
            <Download aria-hidden="true" className="size-4" /> Скачать MP4
          </a>
        )}
        {(result?.status === "running" || result?.status === "queued") && (
          <p role="status" className="text-sm text-subtle">
            Экспортируем видео…
          </p>
        )}
        {result?.status === "failed" && (
          <p role="alert" className="max-h-24 overflow-auto text-sm text-danger">
            {result.message}
          </p>
        )}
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
        {publish && !scene && (
          <div className="grid gap-2 rounded-md border border-edge bg-raised p-2 sm:grid-cols-2">
            {!library && (
              <p className="sm:col-span-2 text-sm text-subtle">
                Сначала откройте папку в панели «Библиотека».
              </p>
            )}
            <StudioSelect
              label="Коллекция"
              value={collectionId}
              onChange={(value) => {
                setCollectionId(value);
                setReplaceId("");
              }}
              options={[
                { value: "", label: "Выберите коллекцию" },
                ...libraryOptions.map((option) => ({ value: option.id, label: option.name })),
              ]}
            />
            <Input
              aria-label="Файл проекта"
              placeholder="design.md"
              value={material}
              onValueChange={setMaterial}
              className={fieldClass}
            />
            <StudioSelect
              label="Тип материала"
              value={materialKind}
              onChange={setMaterialKind}
              options={materialKinds}
            />
            <StudioSelect
              label="Действие с материалом"
              value={replaceId}
              onChange={setReplaceId}
              options={[
                { value: "", label: "Добавить материал" },
                ...(libraryOptions.find((entry) => entry.id === collectionId)?.assets ?? []).map(
                  (asset) => ({ value: asset.id, label: `Обновить ${asset.filename}` }),
                ),
              ]}
            />
          </div>
        )}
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
            skills={options.skills ?? noOptions.skills}
            commands={
              running
                ? data.canInterrupt
                  ? [{ name: "stop", description: "Остановить запрос агента" }]
                  : []
                : [
                    ...(scene
                      ? []
                      : operations.map(({ value, description }) => ({ name: value, description }))),
                    { name: "review", description: "Проверить проект и перечислить проблемы" },
                    ...(data.undo ? [{ name: "undo", description: "Отменить правку агента" }] : []),
                  ]
            }
            actions={
              <ChatActions
                scene={Boolean(scene)}
                publish={publish}
                canUndo={Boolean(data.undo && !running)}
                clearContext={options.clearContext}
                clearDisabled={clearDisabled}
                triggerRef={actionsTrigger}
                onOperation={setOperation}
                onClear={() => setConfirmClear(true)}
                onPublish={() => void togglePublish()}
                onUndo={() => void act("undo", { turn: data.undo, force: false })}
              />
            }
            running={Boolean(data.canInterrupt)}
            accepts={options.accepts}
            models={options.models}
            model={selectedModel}
            contextUsage={data.contextUsage ?? options.contextUsage}
            onModelChange={(value) => {
              setModel(value);
              if (!selectedEffort || !effortsFor(value).includes(selectedEffort)) setEffort(null);
            }}
            efforts={efforts}
            effort={selectedEffort && efforts.includes(selectedEffort) ? selectedEffort : undefined}
            onEffortChange={setEffort}
            onSend={send}
            onInterrupt={() => void act("interrupt", {})}
          />
        )}
      </div>
    </>
  );
}
