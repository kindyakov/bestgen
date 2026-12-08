"use client";

import { Send, Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "@/shared/api/request";
import { exportStatus, type ExportState } from "@/shared/api/exports";
import type { OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";

type Engine = "codex" | "claude";
type Chat = {
  messages: { id: string; role: "author" | "agent"; text: string }[];
  running: boolean;
  issue?: string;
  reload?: string;
  exportId?: string;
  undo?: string;
  available: boolean;
  permission?: { id: string; name: string; description?: string };
};

export function ChatPanel({
  project,
  onUpdated,
}: {
  project: OpenProject;
  onUpdated: (project: OpenProject) => void;
}) {
  const [engine, setEngine] = useState<Engine>("codex");
  return (
    <aside className="space-y-3 rounded-2xl bg-panel p-4" aria-label="Чат с агентом">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Агент</h3>
        <select
          aria-label="Агент"
          value={engine}
          onChange={(event) => setEngine(event.target.value as Engine)}
          className="rounded-lg border border-edge bg-panel p-2 text-sm"
        >
          <option value="codex">Codex</option>
          <option value="claude">Claude Code</option>
        </select>
      </div>
      <Conversation
        key={`${project.projectId}/${engine}`}
        project={project}
        engine={engine}
        onUpdated={onUpdated}
      />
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
  const [draft, setDraft] = useState("");
  const [render, setRender] = useState(false);
  const [duration, setDuration] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ExportState>();
  const [error, setError] = useState("");
  const [conflicts, setConflicts] = useState<string[]>();
  const [publish, setPublish] = useState(false);
  const [material, setMaterial] = useState("");
  const [collectionId, setCollectionId] = useState("");
  const [library, setLibrary] = useState("");
  const [materialKind, setMaterialKind] = useState("style");
  const [replaceId, setReplaceId] = useState("");
  const [libraryOptions, setLibraryOptions] = useState<
    Array<{ id: string; name: string; assets: Array<{ id: string; filename: string }> }>
  >([]);
  const seen = useRef<string | undefined>(undefined);
  const path = `/projects/${project.projectId}/chat/${engine}`;
  const current = useRef(project);
  current.current = project;

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const value = await apiRequest<Chat>(path);
        if (!active) return;
        setData(value);
        if (value.reload && seen.current !== value.reload) {
          seen.current = value.reload;
          const opened = await apiRequest<OpenProject>("/projects/open", "POST", {
            folder: current.current.folder,
          });
          if (active) onUpdated(opened);
        }
        if (value.exportId) {
          const exportJob = await exportStatus(value.exportId);
          if (active) setResult(exportJob);
        }
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : "Сбой чата.");
      } finally {
        if (active) timer = setTimeout(refresh, 1200);
      }
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [path, onUpdated]);

  async function send() {
    setPending(true);
    setError("");
    setResult(undefined);
    try {
      setData(
        await apiRequest<Chat>(`${path}/send`, "POST", {
          text: draft,
          render,
          ...(duration && { duration: Number(duration) }),
          ...(publish && {
            publish: {
              folder: library,
              collectionId,
              file: material,
              kind: materialKind,
              ...(replaceId && { replaceId }),
            },
          }),
        }),
      );
      setDraft("");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Сбой отправки.");
    } finally {
      setPending(false);
    }
  }

  async function decide(id: string, allow: boolean) {
    try {
      await apiRequest(`${path}/permission`, "POST", { permission: id, allow });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Сбой ответа.");
    }
  }

  async function undo(force: boolean) {
    try {
      const value = await apiRequest<{ project?: OpenProject; conflicts?: string[] }>(
        `${path}/undo`,
        "POST",
        { turn: data?.undo, force },
      );
      setConflicts(value.conflicts);
      if (value.project) onUpdated(value.project);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Сбой отмены.");
    }
  }

  async function openPublish() {
    setPublish(!publish);
    const folder = localStorage.getItem("bestgen.library");
    if (!folder || publish) return;
    setLibrary(folder);
    try {
      const result = await apiRequest<{ collections: typeof libraryOptions }>(
        "/library/open",
        "POST",
        { folder },
      );
      setLibraryOptions(result.collections);
      setCollectionId(result.collections[0]?.id ?? "");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Сбой загрузки коллекций.");
    }
  }

  return (
    <>
      {data?.available === false && (
        <p className="text-sm text-subtle">Для Claude Code нужен локальный вход.</p>
      )}
      <ol aria-label="Переписка" className="max-h-80 space-y-3 overflow-auto">
        {data?.messages.map((entry) => (
          <li
            key={entry.id}
            className={`rounded-xl px-3 py-2 text-sm whitespace-pre-wrap wrap-anywhere ${entry.role === "author" ? "bg-control-hover" : "bg-canvas"}`}
          >
            {entry.text}
          </li>
        ))}
      </ol>
      {data?.running && (
        <p role="status" className="text-sm text-subtle">
          Агент работает…
        </p>
      )}
      {data?.permission && (
        <div className="space-y-2 rounded-lg border border-edge p-3 text-sm">
          <p>Агент просит разрешение: {data.permission.name}</p>
          {data.permission.description && <p>{data.permission.description}</p>}
          <div className="flex flex-wrap gap-2">
            <ActionButton onClick={() => decide(data.permission!.id, true)}>Разрешить</ActionButton>
            <ActionButton onClick={() => decide(data.permission!.id, false)}>
              Отклонить
            </ActionButton>
          </div>
        </div>
      )}
      {(error || data?.issue) && (
        <p role="alert" className="text-sm text-danger">
          {error || data?.issue}
        </p>
      )}
      {result?.downloadUrl && (
        <a className="font-medium text-focus underline" href={result.downloadUrl} download>
          Скачать MP4
        </a>
      )}
      {result?.status === "running" && (
        <p role="status" className="text-sm text-subtle">
          Рендерим видео…
        </p>
      )}
      {result?.status === "failed" && (
        <p role="alert" className="max-h-24 overflow-auto text-sm text-danger">
          {result.message}
        </p>
      )}
      {data?.undo && !data.running && (
        <ActionButton intent="quiet" onClick={() => undo(false)}>
          <Undo2 aria-hidden="true" className="size-4" />
          Отменить правку агента
        </ActionButton>
      )}
      {conflicts?.length ? (
        <div className="space-y-2 rounded-lg border border-edge p-3 text-sm">
          <p>После правки автора изменились файлы: {conflicts.join(", ")}.</p>
          <div className="flex flex-wrap gap-2">
            <ActionButton onClick={() => undo(true)}>Вернуть состояние до правки</ActionButton>
            <ActionButton onClick={() => setConflicts(undefined)}>Оставить как есть</ActionButton>
          </div>
        </div>
      ) : null}
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.trim() && data?.available && !pending && !data.running) void send();
        }}
      >
        <textarea
          value={draft}
          aria-label="Запрос агенту"
          placeholder="Что изменить?"
          rows={3}
          onChange={(event) => setDraft(event.target.value)}
          className="w-full rounded-xl border border-edge bg-canvas p-3 text-sm"
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={render}
            onChange={(event) => setRender(event.target.checked)}
          />
          Собрать MP4 с озвучкой
        </label>
        {render && (
          <label className="flex items-center gap-2 text-sm">
            Хронометраж, с
            <input
              type="number"
              min="1"
              max="7200"
              step="0.01"
              value={duration}
              onChange={(event) => setDuration(event.target.value)}
              className="w-24 rounded-md border border-edge bg-canvas p-1.5"
            />
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          <ActionButton
            type="submit"
            intent="primary"
            disabled={
              !draft.trim() ||
              !data?.available ||
              data.running ||
              pending ||
              (publish && (!collectionId || !material))
            }
          >
            <Send aria-hidden="true" className="size-4" />
            Отправить
          </ActionButton>
          <ActionButton intent="quiet" aria-expanded={publish} onClick={openPublish}>
            Сохранить в библиотеку
          </ActionButton>
        </div>
        {publish && (
          <div className="grid gap-2 text-sm">
            <label>
              Коллекция
              <select
                value={collectionId}
                onChange={(event) => {
                  setCollectionId(event.target.value);
                  setReplaceId("");
                }}
                className="ml-2 rounded border border-edge bg-canvas p-1.5"
              >
                <option value="">Выберите коллекцию</option>
                {libraryOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Файл проекта
              <input
                className="ml-2 rounded border border-edge bg-canvas p-1.5"
                value={material}
                placeholder="design.md"
                onChange={(event) => setMaterial(event.target.value)}
              />
            </label>
            <label>
              Тип
              <select
                className="ml-2 rounded border border-edge bg-canvas p-1.5"
                value={materialKind}
                onChange={(event) => setMaterialKind(event.target.value)}
              >
                <option value="style">Стиль</option>
                <option value="image">Изображение</option>
                <option value="audio">Аудио</option>
                <option value="settings">Настройки</option>
              </select>
            </label>
            <label>
              Действие
              <select
                className="ml-2 rounded border border-edge bg-canvas p-1.5"
                value={replaceId}
                onChange={(event) => setReplaceId(event.target.value)}
              >
                <option value="">Добавить материал</option>
                {libraryOptions
                  .find((entry) => entry.id === collectionId)
                  ?.assets.map((asset) => (
                    <option key={asset.id} value={asset.id}>
                      Обновить {asset.filename}
                    </option>
                  ))}
              </select>
            </label>
          </div>
        )}
      </form>
    </>
  );
}
