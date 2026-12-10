"use client";

import { FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input";
import { ArrowUpRight, File, Folder, FolderOpen, ImagePlus } from "lucide-react";
import { useState } from "react";
import { projectFileUrl, requestProject, type OpenProject } from "@/shared/api/projects";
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
            <summary className="cursor-pointer truncate rounded-md px-2 py-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-focus">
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
            className="group flex min-h-9 items-center gap-2.5 rounded-md px-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-focus"
            title={prefix + name}
            href={projectFileUrl(previewUrl, prefix + name)}
            target="_blank"
            rel="noreferrer"
          >
            <File aria-hidden className="size-4 shrink-0 text-subtle" />
            <span className="min-w-0 flex-1 truncate font-mono">{name}</span>
            <ArrowUpRight
              aria-hidden="true"
              className="size-3.5 shrink-0 text-subtle group-hover:text-focus"
            />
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
    <div>
      <div className="px-2 pb-2">
        <FileList
          files={(project.files ?? []).filter(
            (name) => !["scenario.md", "design.md", "narration.md"].includes(name),
          )}
          previewUrl={project.previewUrl}
        />
      </div>
      <div className="flex items-center gap-2 border-t border-edge p-2.5">
        <FileInput
          className="min-w-0 flex-1"
          multiple
          value={[]}
          disabled={busy}
          accept=".png,.jpg,.jpeg,.webp,.avif,.gif"
          onValueChange={upload}
          onReject={() => setError("Выберите изображение PNG, JPEG, WebP, GIF или AVIF.")}
        >
          <FileInputDropzone className="rounded-md data-drag-accept:ring-2 data-drag-accept:ring-focus">
            <FileInputTrigger render={<ActionButton className="w-full px-2 text-xs" />}>
              <ImagePlus aria-hidden className="size-4" />
              {busy ? "Загружаем…" : "Добавить изображения"}
            </FileInputTrigger>
          </FileInputDropzone>
        </FileInput>
        <ActionButton
          intent="secondary"
          aria-label="В Проводнике"
          title="В Проводнике"
          className="size-9 shrink-0 px-0 text-subtle"
          onClick={async () => {
            try {
              await apiRequest<OpenedExplorer>(base + "/explorer", "POST");
              setError("");
            } catch (e) {
              setError(e instanceof Error ? e.message : "Не удалось открыть папку.");
            }
          }}
        >
          <FolderOpen aria-hidden className="size-4" />
        </ActionButton>
      </div>
      {message && (
        <p role="status" className="px-3 pb-3 text-xs text-subtle">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="px-3 pb-3 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
