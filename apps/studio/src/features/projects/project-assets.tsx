"use client";

import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input";
import { ChevronRight, File, Folder, FolderOpen, ImagePlus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { requestProject, type OpenProject } from "@/shared/api/projects";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";
import { ActionTooltip } from "@/shared/ui/action-tooltip";
import { ProjectFileDialog } from "./project-file-dialog";

type UploadedImage =
  paths["/projects/{id}/images"]["post"]["responses"][200]["content"]["application/json"];
type OpenedExplorer =
  paths["/projects/{id}/explorer"]["post"]["responses"][200]["content"]["application/json"];

function FileList({
  files,
  onOpen,
  prefix = "",
}: {
  files: string[];
  onOpen: (file: string) => void;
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
          <Collapsible defaultOpen={name === "assets"}>
            <CollapsibleTrigger
              aria-label={`Папка ${prefix}${name}`}
              title={prefix + name}
              render={
                <ActionButton intent="quiet" className="group w-full justify-start gap-1.5 px-2" />
              }
            >
              <ChevronRight
                aria-hidden="true"
                className="size-3 shrink-0 text-subtle group-aria-expanded:rotate-90"
              />
              <Folder aria-hidden="true" className="size-3.5 shrink-0 text-subtle" />
              <span className="min-w-0 flex-1 truncate text-left text-xs font-normal">{name}</span>
            </CollapsibleTrigger>
            <CollapsiblePanel className="ml-3 border-l border-edge pl-1">
              <FileList files={children} onOpen={onOpen} prefix={prefix + name + "/"} />
            </CollapsiblePanel>
          </Collapsible>
        </li>
      ))}
      {leaves.map((name) => (
        <li key={name}>
          <ActionButton
            intent="quiet"
            className="group w-full justify-start gap-2.5 px-2"
            title={prefix + name}
            aria-haspopup="dialog"
            onClick={() => onOpen(prefix + name)}
          >
            <File aria-hidden className="size-4 shrink-0 text-subtle" />
            <span className="min-w-0 flex-1 truncate text-left font-mono text-xs font-normal">
              {name}
            </span>
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 shrink-0 text-subtle group-hover:text-focus"
            />
          </ActionButton>
        </li>
      ))}
    </ul>
  );
}

export function ProjectAssets({
  project,
  onUpdated,
  renderHeader,
  children,
}: {
  project: OpenProject;
  onUpdated: (project: OpenProject) => void;
  renderHeader: (explorer: ReactNode) => ReactNode;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [file, setFile] = useState<string>();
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
    <>
      <FileInput
        className="flex min-h-0 flex-col"
        multiple
        value={[]}
        disabled={busy}
        accept=".png,.jpg,.jpeg,.webp,.avif,.gif"
        onValueChange={upload}
        onReject={() => setError("Выберите изображение PNG, JPEG, WebP, GIF или AVIF.")}
      >
        <FileInputDropzone className="relative flex min-h-0 min-w-0 flex-col items-stretch gap-0 rounded-none border-0 p-0 text-left shadow-none">
          {({ dragAccept, dragReject }) => (
            <>
              {renderHeader(
                <ActionTooltip
                  label="Открыть папку варианта в Проводнике"
                  aria-label="В Проводнике"
                  render={
                    <ActionButton
                      intent="quiet"
                      className="size-8 min-h-8 shrink-0 px-0 text-subtle"
                      onClick={async () => {
                        try {
                          await apiRequest<OpenedExplorer>(base + "/explorer", "POST");
                          setError("");
                        } catch (e) {
                          setError(e instanceof Error ? e.message : "Не удалось открыть папку.");
                        }
                      }}
                    />
                  }
                >
                  <FolderOpen aria-hidden="true" className="size-4" />
                </ActionTooltip>,
              )}
              <div className="min-h-0 min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain px-2 py-2">
                {children}
                <FileList
                  files={project.files.filter(
                    (name) => !["scenario.md", "design.md", "narration.md"].includes(name),
                  )}
                  onOpen={setFile}
                />
              </div>
              <footer className="shrink-0 border-t border-edge p-2.5">
                <FileInputTrigger render={<ActionButton className="w-full px-2 text-xs" />}>
                  <ImagePlus aria-hidden="true" className="size-4" />
                  {busy ? "Загружаем…" : "Добавить изображения"}
                </FileInputTrigger>
                {message && (
                  <p role="status" className="mt-2 text-xs text-subtle">
                    {message}
                  </p>
                )}
                {error && (
                  <p role="alert" className="mt-2 text-xs text-danger">
                    {error}
                  </p>
                )}
              </footer>
              {(dragAccept || dragReject) && (
                <div
                  className={`pointer-events-none absolute inset-0 z-10 grid place-items-center border-2 border-dashed bg-panel/90 px-4 text-center text-sm font-semibold ${dragAccept ? "border-focus text-focus" : "border-danger text-danger"}`}
                >
                  {dragAccept
                    ? "Отпустите, чтобы добавить изображения"
                    : "Сюда можно перетащить изображения"}
                </div>
              )}
            </>
          )}
        </FileInputDropzone>
      </FileInput>
      <ProjectFileDialog
        file={file}
        previewUrl={project.previewUrl}
        onClose={() => setFile(undefined)}
      />
    </>
  );
}
