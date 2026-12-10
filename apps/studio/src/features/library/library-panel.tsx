"use client";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { Input } from "@ui-sdk/react/input";
import { Copy, FolderOpen, Link2, Plus, RefreshCw, Settings2, Upload, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { type OpenProject, pickProjectFolder } from "@/shared/api/projects";
import { apiRequest } from "@/shared/api/request";
import { ActionButton } from "@/shared/ui/action-button";
import { FileDropField } from "@/shared/ui/file-drop-field";
import { StudioSelect } from "@/shared/ui/studio-select";

const labels = { style: "Стиль", image: "Изображение", audio: "Аудио", settings: "Настройки" };
const kinds = (Object.keys(labels) as (keyof typeof labels)[]).map((value) => ({
  value,
  label: labels[value],
}));
type Asset = { id: string; filename: string; kind: keyof typeof labels };
type Collection = { id: string; name: string; assets: Asset[] };
const field =
  "min-h-9 min-w-0 rounded-md border border-edge bg-canvas px-3 text-sm focus-visible:outline-2 focus-visible:outline-focus";

export function LibraryPanel({
  project,
  onUpdated,
}: {
  project: OpenProject;
  onUpdated: (project: OpenProject) => void;
}) {
  const [folder, setFolder] = useState("");
  const [location, setLocation] = useState("");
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

  const refresh = useCallback(async (nextFolder: string, selection?: string) => {
    const data = await apiRequest<{ folder: string; collections: Collection[] }>(
      "/library/open",
      "POST",
      { folder: nextFolder },
    );
    setFolder(data.folder);
    setLocation(data.folder);
    localStorage.setItem("bestgen.library", data.folder);
    setCollections(data.collections);
    setSelectedId((current) => {
      const next = selection ?? current;
      return data.collections.some((entry) => entry.id === next)
        ? next
        : (data.collections[0]?.id ?? "");
    });
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem("bestgen.library");
    if (saved) void refresh(saved).catch((problem: Error) => setError(problem.message));
  }, [refresh]);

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

  async function apply(assetId: string) {
    const copied = await apiRequest<{ project: OpenProject; path: string }>(
      "/library/apply",
      "POST",
      {
        folder,
        collectionId: selectedId,
        projectId: project.projectId,
        assetId,
      },
    );
    onUpdated(copied.project);
    setStatus(`Материал скопирован в проект: ${copied.path}`);
  }

  const collectionOptions = collections.map((entry) => ({ value: entry.id, label: entry.name }));

  return (
    <section aria-label="Материалы библиотеки">
      <div
        className={folder ? "flex items-center justify-between gap-2 px-3 pt-3" : "space-y-3 p-3"}
      >
        {folder ? (
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-ink">Подключённая папка</p>
            <p className="truncate text-xs text-subtle" title={folder} dir="auto">
              {folder}
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-edge bg-canvas/65 p-3">
            <p className="text-sm font-medium text-ink">Библиотека не подключена</p>
            <p className="mt-1 text-xs leading-5 text-subtle">
              Подключите папку с общими стилями, изображениями и аудио.
            </p>
          </div>
        )}
        {folder && (
          <ActionButton
            intent="quiet"
            disabled={busy}
            onClick={() => run(() => refresh(folder))}
            aria-label="Обновить библиотеку"
            title="Обновить библиотеку"
            className="size-8 min-h-8 px-0"
          >
            <RefreshCw aria-hidden="true" className="size-3.5" />
          </ActionButton>
        )}
        <Dialog>
          <DialogTrigger
            render={
              <ActionButton
                intent={folder ? "quiet" : "primary"}
                className={folder ? "size-8 min-h-8 shrink-0 px-0" : "w-full"}
              />
            }
            aria-label={folder ? "Управление библиотекой" : "Подключить библиотеку"}
            title={folder ? "Управление библиотекой" : "Подключить библиотеку"}
          >
            {folder ? (
              <Settings2 aria-hidden="true" className="size-4" />
            ) : (
              <>
                <Link2 aria-hidden="true" className="size-4" /> Подключить библиотеку
              </>
            )}
          </DialogTrigger>
          <DialogContent
            data-studio-overlay
            className="fixed inset-0 z-40 m-auto h-fit transform-none max-h-[85svh] w-[min(37rem,calc(100vw-2rem))] space-y-4 overflow-auto rounded-xl border border-edge bg-panel p-5 text-ink shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <DialogTitle className="text-lg font-semibold">Управление библиотекой</DialogTitle>
              <DialogClose
                render={<ActionButton intent="quiet" />}
                aria-label="Закрыть управление библиотекой"
              >
                <X aria-hidden="true" className="size-4" />
              </DialogClose>
            </div>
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
                <FolderOpen aria-hidden="true" className="size-4" /> Выбрать библиотеку
              </ActionButton>
              <Input
                aria-label="Путь к библиотеке"
                placeholder="Папка библиотеки"
                className={`${field} flex-1`}
                value={location}
                onValueChange={setLocation}
              />
              <ActionButton
                disabled={busy || !location.trim()}
                onClick={() => run(() => refresh(location.trim()))}
              >
                Открыть библиотеку
              </ActionButton>
            </div>
            {folder && (
              <div className="flex flex-wrap gap-2">
                <Input
                  aria-label="Название новой коллекции"
                  placeholder="Название коллекции"
                  value={name}
                  onValueChange={setName}
                  className={`${field} flex-1`}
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
                  <Plus aria-hidden="true" className="size-4" /> Создать коллекцию
                </ActionButton>
              </div>
            )}
            {selected && (
              <div className="space-y-3 border-t border-edge pt-4">
                <StudioSelect
                  label="Коллекция для загрузки"
                  value={selectedId}
                  onChange={(value) => {
                    setSelectedId(value);
                    setReplaceId("");
                  }}
                  options={collectionOptions}
                />
                <FileDropField
                  label="Файл материала"
                  file={file}
                  disabled={busy}
                  onChange={setFile}
                />
                <div className="flex flex-wrap gap-2">
                  <StudioSelect
                    label="Вид материала"
                    value={materialKind}
                    onChange={setMaterialKind}
                    options={kinds}
                  />
                  <StudioSelect
                    label="Материал для замены"
                    value={replaceId}
                    onChange={setReplaceId}
                    options={[
                      { value: "", label: "Новый материал" },
                      ...selected.assets.map((asset) => ({
                        value: asset.id,
                        label: asset.filename,
                      })),
                    ]}
                  />
                  <ActionButton disabled={busy || !file} onClick={() => run(upload)}>
                    <Upload aria-hidden="true" className="size-4" />
                    {replaceId ? "Обновить версию" : "Добавить материал"}
                  </ActionButton>
                </div>
              </div>
            )}
            {error && (
              <p className="text-sm text-danger" role="alert">
                {error}
              </p>
            )}
            {status && (
              <p className="text-sm text-success" role="status">
                {status}
              </p>
            )}
          </DialogContent>
        </Dialog>
      </div>
      {(folder || status || error) && (
        <div className="grid gap-2 px-3 pb-3 pt-2">
          {folder &&
            (!selected ? (
              <p className="px-0.5 text-xs text-subtle">
                Создайте первую коллекцию в настройках библиотеки.
              </p>
            ) : (
              <>
                <StudioSelect
                  label="Коллекция"
                  value={selectedId}
                  onChange={(value) => {
                    setSelectedId(value);
                    setReplaceId("");
                  }}
                  options={collectionOptions}
                />
                {selected.assets.length > 0 ? (
                  <ul className="max-h-64 space-y-1 overflow-auto" aria-label="Материалы коллекции">
                    {selected.assets.map((asset) => (
                      <li
                        key={asset.id}
                        className="flex items-center justify-between gap-2 rounded-md bg-canvas pl-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium" title={asset.filename}>
                            {asset.filename}
                          </p>
                          <p className="text-xs text-subtle">{labels[asset.kind]}</p>
                        </div>
                        <ActionButton
                          intent="quiet"
                          disabled={busy}
                          onClick={() => run(() => apply(asset.id))}
                          aria-label={`Скопировать в проект ${asset.filename}`}
                          title="Скопировать в проект"
                          className="size-8 min-h-8 shrink-0 px-0"
                        >
                          <Copy aria-hidden="true" className="size-3.5" />
                        </ActionButton>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-0.5 text-xs text-subtle">В коллекции пока нет материалов.</p>
                )}
              </>
            ))}
          {status && (
            <p className="text-xs text-success" role="status">
              {status}
            </p>
          )}
          {error && (
            <p className="text-xs text-danger" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
