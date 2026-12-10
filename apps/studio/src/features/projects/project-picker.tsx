import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import {
  ArrowRight,
  CircleAlert,
  Clock3,
  Folder,
  FolderOpen,
  LoaderCircle,
  SquareTerminal,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { NewProjectOptions, ProjectFormat, ProjectTemplate } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import { StudioSelect } from "@/shared/ui/studio-select";
import { ProjectTemplateGallery } from "./project-template-gallery";

export const projectFormats = [
  { value: "9:16", label: "9:16 · Вертикальный" },
  { value: "16:9", label: "16:9 · Горизонтальный" },
] as const;

export function ProjectPicker({
  compact,
  folders,
  pending,
  problem,
  onOpen,
  onChoose,
  onCancel,
}: {
  compact: boolean;
  folders: string[];
  pending?: "project" | "dialog";
  problem: string;
  onOpen: (folder: string, options?: NewProjectOptions) => void;
  onChoose: (options: NewProjectOptions) => void;
  onCancel: () => void;
}) {
  const [path, setPath] = useState("");
  const [manual, setManual] = useState(false);
  const [format, setFormat] = useState<ProjectFormat>("9:16");
  const [template, setTemplate] = useState<ProjectTemplate>();
  const pathInput = useRef<HTMLInputElement>(null);
  const options = { format, template: template?.id };
  const opening = pending === "project";

  useEffect(() => {
    if (manual) pathInput.current?.focus();
  }, [manual]);

  return (
    <section
      className={
        compact
          ? "space-y-5"
          : "grid gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] md:gap-10"
      }
    >
      {!compact && (
        <div className="flex flex-col justify-center gap-5 px-1 py-3 md:py-11">
          <div className="flex items-center gap-2 text-sm font-semibold text-success">
            <span className="size-2 rounded-full bg-current" /> Локальная студия
          </div>
          <h1 className="text-5xl leading-[0.96] font-bold tracking-[-0.065em] sm:text-7xl">
            Студия видео
          </h1>
          <p className="max-w-sm text-base leading-7 text-subtle">
            Создавайте сцены вместе с агентом, монтируйте на таймлайне и экспортируйте в MP4.
          </p>
        </div>
      )}
      <div className={compact ? undefined : "rounded-2xl border border-edge bg-panel p-6 sm:p-8"}>
        {!compact && (
          <div className="mb-5 flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-action text-on-action">
              <FolderOpen aria-hidden="true" className="size-5" />
            </span>
            <h2 className="text-xl font-semibold tracking-tight">Открыть проект</h2>
          </div>
        )}
        {!compact && (
          <p className="text-sm leading-6 text-subtle">
            Выберите папку с композицией HyperFrames или пустую папку для нового проекта.
          </p>
        )}
        {compact && <h3 className="mb-2.5 text-sm font-semibold">Папка проекта</h3>}
        <div
          className={
            compact ? "grid gap-2 sm:grid-cols-2" : "mt-5 flex flex-wrap items-center gap-2"
          }
        >
          <ActionButton
            intent="primary"
            disabled={Boolean(pending)}
            onClick={() => onChoose(options)}
            className="min-h-10"
          >
            <FolderOpen aria-hidden="true" className="size-4" /> Выбрать папку
          </ActionButton>
          <ActionButton
            intent={compact ? "secondary" : "quiet"}
            disabled={opening}
            aria-expanded={manual}
            aria-controls="manual-project-path"
            className={compact ? "min-h-10" : undefined}
            onClick={() => {
              onCancel();
              setManual(!manual);
            }}
          >
            <SquareTerminal aria-hidden="true" className="size-4" /> Ввести путь вручную
          </ActionButton>
        </div>
        <div id="manual-project-path" hidden={!manual}>
          <form
            className={
              compact
                ? "mt-3 flex flex-wrap items-end gap-2 rounded-lg border border-edge bg-canvas/60 p-3"
                : "mt-4 flex flex-wrap items-end gap-3"
            }
            onSubmit={(event) => {
              event.preventDefault();
              if (!opening && path.trim()) onOpen(path.trim(), options);
            }}
          >
            <Field name="folder" className="min-w-0 flex-[1_1_12rem]">
              <FieldLabel className="mb-1.5 block text-sm font-medium">Путь к папке</FieldLabel>
              <Input
                ref={pathInput}
                value={path}
                onValueChange={setPath}
                placeholder={"C:\\Видео\\Мой проект"}
                required
                className="min-h-9 w-full rounded-md border border-edge bg-canvas px-3 text-ink focus-visible:outline-2 focus-visible:outline-focus"
              />
            </Field>
            <ActionButton type="submit" disabled={opening || !path.trim()}>
              Открыть <ArrowRight aria-hidden="true" className="size-4" />
            </ActionButton>
          </form>
        </div>
        <div className={compact ? "mt-5 rounded-lg border border-edge bg-canvas/60 p-3" : "mt-4"}>
          {compact && <h3 className="mb-2.5 text-sm font-semibold">Новый проект</h3>}
          <div className="flex flex-wrap items-center gap-2">
            {!compact && <span className="text-xs text-subtle">Формат нового проекта</span>}
            <StudioSelect
              label="Формат нового проекта"
              value={format}
              onChange={setFormat}
              options={projectFormats}
            />
            <ProjectTemplateGallery
              disabled={Boolean(pending)}
              format={format}
              selected={template}
              onSelect={setTemplate}
            />
          </div>
        </div>
        {pending && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-md border border-edge bg-raised px-3 py-2">
            <p role="status" className="mr-auto flex items-center gap-2 text-sm text-subtle">
              <LoaderCircle
                aria-hidden="true"
                className="size-4 shrink-0 motion-safe:animate-spin"
              />
              {opening ? "Открываем композицию…" : "Выберите папку в окне Windows…"}
            </p>
            {!opening && (
              <ActionButton intent="quiet" onClick={onCancel}>
                Отменить выбор
              </ActionButton>
            )}
          </div>
        )}
        {problem && (
          <p role="alert" className="mt-4 flex items-start gap-2 text-sm text-danger">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {problem}
          </p>
        )}
      </div>
      {folders.length > 0 && (
        <div
          className={
            compact ? "border-t border-edge pt-4" : "border-t border-edge pt-5 md:col-span-2"
          }
        >
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Clock3 aria-hidden="true" className="size-4 text-subtle" /> Недавние проекты
          </h2>
          <ul className={`mt-3 grid gap-2 ${compact ? "" : "sm:grid-cols-2 xl:grid-cols-3"}`}>
            {folders.map((folder) => (
              <li key={folder} className="min-w-0">
                <ActionButton
                  disabled={opening}
                  onClick={() => onOpen(folder)}
                  className="h-auto w-full justify-start gap-3 bg-panel py-2.5 text-left"
                >
                  <Folder aria-hidden="true" className="size-4 shrink-0 text-subtle" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{folder.split(/[\\/]/).at(-1) || folder}</span>
                    <span className="block truncate text-xs font-normal text-subtle">{folder}</span>
                  </span>
                  <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-subtle" />
                </ActionButton>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
