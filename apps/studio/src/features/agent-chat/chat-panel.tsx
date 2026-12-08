"use client";

import type { ChatOperation } from "@bestgen/workerdeck/chat";
import { Input } from "@ui-sdk/react/input";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { BookmarkPlus, Download, Plus, X, MessageSquareText, Undo2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "@/shared/api/request";
import { exportStatus, type ExportState } from "@/shared/api/exports";
import type { OpenProject } from "@/shared/api/projects";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";
import { StudioSelect } from "@/shared/ui/studio-select";

const WorkerDeckTranscript = dynamic(
  () => import("./worker-deck-chat").then((module) => module.WorkerDeckTranscript),
  { ssr: false },
);
const WorkerDeckComposer = dynamic(
  () => import("./worker-deck-chat").then((module) => module.WorkerDeckComposer),
  { ssr: false },
);
const engines = [
  { value: "codex", label: "Codex" },
  { value: "claude", label: "Claude Code" },
] as const;
const materialKinds = [
  { value: "style", label: "Стиль" },
  { value: "image", label: "Изображение" },
  { value: "audio", label: "Аудио" },
  { value: "settings", label: "Настройки" },
] as const;
const operations = [
  { value: "narrate", label: "Озвучка" },
  { value: "export", label: "Экспорт MP4" },
  { value: "narrate-and-export", label: "MP4 с озвучкой" },
] as const;

type Engine = (typeof engines)[number]["value"];
type MaterialKind = (typeof materialKinds)[number]["value"];
type Chat =
  paths["/projects/{id}/chat/{engine}"]["get"]["responses"][200]["content"]["application/json"];
type ChatOptions =
  paths["/projects/{id}/chat/{engine}/options"]["get"]["responses"][200]["content"]["application/json"];
type Send =
  paths["/projects/{id}/chat/{engine}/send"]["post"]["requestBody"]["content"]["application/json"];
const noOptions: ChatOptions = { models: [], accepts: [] };
const fieldClass =
  "min-h-9 w-full rounded-md border border-edge bg-canvas px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-focus";

export function ChatPanel({
  project,
  onUpdated,
}: {
  project: OpenProject;
  onUpdated: (project: OpenProject) => void;
}) {
  const [engine, setEngine] = useState<Engine>("codex");
  return (
    <aside
      className="bestgen-chat wd-root flex h-[min(47rem,calc(100svh-8.5rem))] min-h-[28rem] min-w-0 flex-col overflow-hidden rounded-xl border border-edge bg-panel md:col-span-2 lg:col-span-1 lg:h-full lg:min-h-0"
      aria-label="Чат с агентом"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-edge px-3 py-2.5 sm:px-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <MessageSquareText aria-hidden="true" className="size-4 text-focus" /> Чат с агентом
        </h2>
        <StudioSelect
          label="Агент"
          value={engine}
          onChange={setEngine}
          options={engines}
          className="w-auto min-w-0"
        />
      </div>
      <Conversation key={engine} project={project} engine={engine} onUpdated={onUpdated} />
    </aside>
  );
}

function Conversation({
  project,
  engine,
  onUpdated,
}: {
  project: OpenProject;
  engine: Engine;
  onUpdated: (project: OpenProject) => void;
}) {
  const [data, setData] = useState<Chat>();
  const [options, setOptions] = useState<ChatOptions>(noOptions);
  const [model, setModel] = useState<string>();
  const [operation, setOperation] = useState<ChatOperation>("edit");
  const narrate = operation === "narrate" || operation === "narrate-and-export";
  const [duration, setDuration] = useState("");
  const [pending, setPending] = useState(false);
  const [exportJob, setExportJob] = useState<ExportState>();
  const [error, setError] = useState("");
  const [connectionError, setConnectionError] = useState("");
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
  const seen = useRef<string | undefined>(undefined);
  const path = `/projects/${project.projectId}/chat/${engine}`;
  const currentFolder = project.folder;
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
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let previousPayload: string | undefined;
    async function refresh() {
      try {
        const value = await apiRequest<Chat>(path);
        if (!active) return;
        const payload = JSON.stringify(value);
        if (payload !== previousPayload) {
          previousPayload = payload;
          setData(value);
        }
        setConnectionError("");
        if (value.reload && seen.current !== value.reload) {
          const opened = await apiRequest<OpenProject>("/projects/open", "POST", {
            folder: currentFolder,
          });
          if (active) {
            seen.current = value.reload;
            onUpdated(opened);
          }
        }
      } catch (failure) {
        if (active) setConnectionError(failure instanceof Error ? failure.message : "Сбой чата.");
      } finally {
        if (active) timer = setTimeout(refresh, running ? 700 : 3000);
      }
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [path, onUpdated, currentFolder, running]);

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

  async function send(text: string, files: File[]) {
    if ((!text.trim() && !files.length) || !data?.available) return false;
    if (pending || running) {
      setError("Дождитесь завершения текущего запроса. Черновик сохранён.");
      return false;
    }
    if (publish && (!library || !collectionId || !material.trim())) {
      setError("Выберите коллекцию и укажите файл для публикации.");
      return false;
    }
    if (
      narrate &&
      duration &&
      (!Number.isFinite(Number(duration)) || Number(duration) <= 0 || Number(duration) > 7200)
    ) {
      setError("Укажите хронометраж больше 0 и не больше 7200 секунд.");
      return false;
    }
    setPending(true);
    setError("");
    setExportJob(undefined);
    try {
      const parameters: Send = {
        text,
        operation,
        ...(model && { model }),
        ...(narrate && duration && { duration: Number(duration) }),
        ...(publish && {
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
      setData(await apiRequest<Chat>(`${path}/send`, "POST", body));
      setOperation("edit");
      return true;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Сбой отправки.");
      return false;
    } finally {
      setPending(false);
    }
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

  const status = !data
    ? "Подключаемся"
    : !data.available
      ? "Требуется вход"
      : data.permission
        ? "Нужно разрешение"
        : running
          ? "Агент работает"
          : "Готов к работе";

  return (
    <>
      <div
        className="flex shrink-0 items-center gap-2 border-b border-edge bg-canvas/55 px-4 py-2 text-xs text-subtle"
        role="status"
      >
        <span
          className={`size-1.5 rounded-full ${running ? "bg-focus motion-safe:animate-pulse" : data?.available ? "bg-success" : "bg-subtle"}`}
        />
        {status}
      </div>
      <WorkerDeckTranscript chat={data} />
      <div className="max-h-[55%] shrink-0 space-y-2 overflow-auto bg-panel px-1 pb-1">
        {data?.available === false && (
          <p className="text-sm text-subtle">Войдите в Claude Code в терминале.</p>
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
        {(error || connectionError || data?.issue) && (
          <p
            role="alert"
            className="max-h-24 overflow-auto rounded-md bg-raised p-2 text-sm text-danger"
          >
            {error || connectionError || data?.issue}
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
        {publish && (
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
        {operation !== "edit" && (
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
        {data?.available && (
          <WorkerDeckComposer
            actions={
              <Menu
                onAction={(value) => {
                  const item = operations.find((item) => item.value === value);
                  if (item) setOperation(item.value);
                  else if (value === "publish") void togglePublish();
                  else void act("undo", { turn: data?.undo, force: false });
                }}
              >
                <MenuTrigger
                  render={<ActionButton intent="quiet" className="size-8 min-h-8 px-0" />}
                  aria-label="Добавить действие"
                  title="Добавить действие"
                >
                  <Plus aria-hidden="true" className="size-4" />
                </MenuTrigger>
                <MenuContent className="z-50 min-w-48 rounded-lg border border-edge bg-panel p-1 text-sm text-ink shadow-xl">
                  {operations.map((item) => (
                    <MenuItem
                      key={item.value}
                      value={item.value}
                      className="cursor-pointer rounded-md px-3 py-2 data-highlighted:bg-control-hover"
                    >
                      {item.label}
                    </MenuItem>
                  ))}
                  <MenuItem
                    value="publish"
                    className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 data-highlighted:bg-control-hover"
                  >
                    <BookmarkPlus aria-hidden="true" className="size-4" />{" "}
                    {publish ? "Скрыть настройки публикации" : "Сохранить в библиотеку"}
                  </MenuItem>
                  {data?.undo && !running && (
                    <MenuItem
                      value="undo"
                      className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 data-highlighted:bg-control-hover"
                    >
                      <Undo2 aria-hidden="true" className="size-4" /> Отменить правку агента
                    </MenuItem>
                  )}
                </MenuContent>
              </Menu>
            }
            running={Boolean(data.canInterrupt)}
            accepts={options.accepts}
            models={options.models}
            model={model ?? options.model}
            onModelChange={setModel}
            onSend={send}
            onInterrupt={() => void act("interrupt", {})}
          />
        )}
      </div>
    </>
  );
}
