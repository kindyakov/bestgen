"use client";

import { FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input";
import { File, Folder, FolderOpen, ImagePlus } from "lucide-react";
import { useState } from "react";
import { requestProject, type OpenProject } from "@/shared/api/projects";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";

type UploadedImage =
  paths["/projects/{id}/images"]["post"]["responses"][200]["content"]["application/json"];
type OpenedExplorer =
  paths["/projects/{id}/explorer"]["post"]["responses"][200]["content"]["application/json"];

function FileList({
  files,
  previewUrl,
  prefix = "",
}: {
  files: string[];
  previewUrl: string;
  prefix?: string;
}) {
  const groups = new Map<string, string[]>();
  const leaves: string[] = [];
  for (const file of files) {
    const slash = file.indexOf("/");
    if (slash < 0) {
      leaves.push(file);
      continue;
    }
    const folder = file.slice(0, slash);
    if (!groups.has(folder)) groups.set(folder, []);
    groups.get(folder)!.push(file.slice(slash + 1));
  }
  return (
    <ul className="min-w-0 text-xs">
      {[...groups].map(([name, children]) => (
        <li key={name}>
          <details open={name === "assets" || undefined}>
            <summary className="cursor-pointer truncate rounded px-2 py-1.5 hover:bg-raised">
              <Folder aria-hidden className="mx-1 inline size-3.5 text-subtle" />
              {name}
            </summary>
            <div className="ml-3 border-l border-edge pl-1">
              <FileList files={children} previewUrl={previewUrl} prefix={prefix + name + "/"} />
            </div>
          </details>
        </li>
      ))}
      {leaves.map((name) => (
        <li key={name}>
          <a
            className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-raised"
            title={prefix + name}
            href={
              previewUrl.slice(0, previewUrl.lastIndexOf("/") + 1) +
              (prefix + name).split("/").map(encodeURIComponent).join("/")
            }
            target="_blank"
            rel="noreferrer"
          >
            <File aria-hidden className="size-3.5 shrink-0 text-subtle" />
            <span className="truncate">{name}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ProjectAssets({
  project,
  onUpdated,
}: {
  project: OpenProject;
  onUpdated: (project: OpenProject) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const base = "/projects/" + project.projectId;
  async function upload(files: File[]) {
    if (!files.length || busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    let count = 0;
    try {
      for (const file of files) {
        const body = new FormData();
        body.set("file", file);
        await apiRequest<UploadedImage>(base + "/images", "POST", body);
        count++;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить файл.");
    }
    try {
      if (count) {
        onUpdated(await requestProject(project.folder));
        setMessage("Добавлено в assets: " + count);
      }
    } catch {
      setError("Файлы сохранены. Обновите превью, чтобы перечитать папку.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 px-2 pb-2">
      <FileList
        files={(project.files ?? []).filter(
          (name) => !["scenario.md", "design.md", "narration.md"].includes(name),
        )}
        previewUrl={project.previewUrl}
      />
      <FileInput
        multiple
        value={[]}
        disabled={busy}
        accept=".png,.jpg,.jpeg,.webp,.avif,.gif"
        onValueChange={upload}
        onReject={() => setError("Выберите изображение PNG, JPEG, WebP, GIF или AVIF.")}
      >
        <FileInputDropzone className="rounded-lg border border-dashed border-edge p-1 text-center data-drag-accept:border-focus">
          <FileInputTrigger render={<ActionButton intent="quiet" className="w-full" />}>
            <ImagePlus aria-hidden className="size-4" />
            {busy ? "Загружаем…" : "Добавить изображения"}
          </FileInputTrigger>
        </FileInputDropzone>
      </FileInput>
      <ActionButton
        intent="quiet"
        className="w-full"
        onClick={async () => {
          try {
            await apiRequest<OpenedExplorer>(base + "/explorer", "POST");
            setError("");
          } catch (e) {
            setError(e instanceof Error ? e.message : "Не удалось открыть папку.");
          }
        }}
      >
        <FolderOpen aria-hidden className="size-4" />В Проводнике
      </ActionButton>
      {message && (
        <p role="status" className="text-xs text-subtle">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
