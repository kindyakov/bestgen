"use client";

import { Bookmark, Copy, FolderOpen, Plus, Upload } from "lucide-react";
import { useState } from "react";
import type { OpenProject } from "@/shared/api/projects";
import { pickProjectFolder } from "@/shared/api/projects";
import { apiRequest } from "@/shared/api/request";
import { ActionButton } from "@/shared/ui/action-button";

const labels = { style: "Стиль", image: "Изображение", audio: "Аудио", settings: "Настройки" };
type Asset = { id: string; filename: string; kind: keyof typeof labels };
type Collection = { id: string; name: string; assets: Asset[] };

export function LibraryPanel({
  project,
  onUpdated,
}: {
  project: OpenProject;
  onUpdated: (project: OpenProject) => void;
}) {
  const [folder, setFolder] = useState("");
  const [collections, setCollections] = useState<Collection[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [name, setName] = useState("");
  const [file, setFile] = useState<File>();
  const [materialKind, setMaterialKind] = useState<keyof typeof labels>("style");
  const [replaceId, setReplaceId] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const selected = collections.find((entry) => entry.id === selectedId);
  const field = "rounded-md border border-edge bg-canvas px-3 py-2 text-sm";

  async function refresh(nextFolder: string, selection = selectedId) {
    const data = await apiRequest<{ folder: string; collections: Collection[] }>(
      "/library/open",
      "POST",
      { folder: nextFolder },
    );
    setFolder(data.folder);
    localStorage.setItem("bestgen.library", data.folder);
    setCollections(data.collections);
    setSelectedId(
      data.collections.some((entry) => entry.id === selection)
        ? selection
        : (data.collections[0]?.id ?? ""),
    );
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Сбой библиотеки.");
    } finally {
      setBusy(false);
    }
  }

  async function upload() {
    if (!selected || !file) return;
    const form = new FormData();
    form.set("folder", folder);
    form.set("collectionId", selected.id);
    form.set("kind", materialKind);
    form.set("file", file);
    if (replaceId) form.set("replaceId", replaceId);
    const response = await fetch("/api/bestgen/library/upload", { method: "POST", body: form });
    if (!response.ok) throw new Error((await response.json()).message);
    setReplaceId("");
    setFile(undefined);
    await refresh(folder);
    setStatus("Версия сохранена в библиотеке.");
  }

  return (
    <details className="space-y-4 rounded-2xl bg-panel px-5 py-4 shadow-sm">
      <summary className="cursor-pointer font-semibold">
        <Bookmark aria-hidden="true" className="mr-2 inline size-4" />
        Библиотека
      </summary>
      <div className="flex flex-wrap gap-2">
        <ActionButton
          disabled={busy}
          onClick={() =>
            run(async () => {
              const path = await pickProjectFolder();
              if (path) await refresh(path);
            })
          }
        >
          <FolderOpen aria-hidden="true" className="size-4" />
          Выбрать библиотеку
        </ActionButton>
        <input
          aria-label="Путь к библиотеке"
          placeholder="Папка библиотеки"
          className={`${field} min-w-48 flex-1`}
          value={folder}
          onChange={(event) => setFolder(event.target.value)}
        />
        <ActionButton
          disabled={busy}
          onClick={() =>
            run(() => refresh(folder || localStorage.getItem("bestgen.library") || ""))
          }
        >
          Открыть библиотеку
        </ActionButton>
      </div>
      {folder && (
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Коллекция"
            className={field}
            value={selectedId}
            onChange={(event) => {
              setSelectedId(event.target.value);
              setReplaceId("");
            }}
          >
            {!collections.length && <option value="">Нет коллекций</option>}
            {collections.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
          <input
            aria-label="Название новой коллекции"
            placeholder="Название коллекции"
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={field}
          />
          <ActionButton
            disabled={busy || !name.trim()}
            onClick={() =>
              run(async () => {
                const created = await apiRequest<Collection>("/library/create", "POST", {
                  folder,
                  name,
                });
                setName("");
                await refresh(folder, created.id);
              })
            }
          >
            <Plus aria-hidden="true" className="size-4" />
            Создать коллекцию
          </ActionButton>
        </div>
      )}
      {selected && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="file"
              aria-label="Файл материала"
              onChange={(event) => setFile(event.target.files?.[0])}
              className="text-sm"
            />
            <select
              aria-label="Вид материала"
              className={field}
              value={materialKind}
              onChange={(event) => setMaterialKind(event.target.value as keyof typeof labels)}
            >
              {(Object.keys(labels) as Array<keyof typeof labels>).map((entry) => (
                <option key={entry} value={entry}>
                  {labels[entry]}
                </option>
              ))}
            </select>
            <select
              aria-label="Материал для замены"
              className={field}
              value={replaceId}
              onChange={(event) => setReplaceId(event.target.value)}
            >
              <option value="">Новый материал</option>
              {selected.assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.filename}
                </option>
              ))}
            </select>
            <ActionButton disabled={busy || !file} onClick={() => run(upload)}>
              <Upload aria-hidden="true" className="size-4" />
              {replaceId ? "Обновить версию" : "Добавить материал"}
            </ActionButton>
          </div>
          <ul className="space-y-1">
            {selected.assets.map((asset) => (
              <li
                key={asset.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-canvas px-3 py-2 text-sm"
              >
                <span>
                  {asset.filename} <span className="text-subtle">· {labels[asset.kind]}</span>
                </span>
                <ActionButton
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const copied = await apiRequest<{ project: OpenProject; path: string }>(
                        "/library/apply",
                        "POST",
                        {
                          folder,
                          collectionId: selected.id,
                          projectId: project.projectId,
                          assetId: asset.id,
                        },
                      );
                      onUpdated(copied.project);
                      setStatus(`Копия сохранена: ${copied.path}`);
                    })
                  }
                >
                  <Copy aria-hidden="true" className="size-4" />
                  Применить копию
                </ActionButton>
              </li>
            ))}
          </ul>
        </>
      )}
      {status && (
        <p role="status" className="text-sm text-subtle">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </details>
  );
}
