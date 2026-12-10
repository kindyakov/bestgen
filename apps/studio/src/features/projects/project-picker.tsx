import "./project-launch.css";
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
import type {
  NewProjectOptions,
  ProjectFormat,
  ProjectTemplateSelection,
} from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import { StudioSelect } from "@/shared/ui/studio-select";
import { ProjectBeams } from "./project-beams";
import { ProjectTemplateGallery } from "./project-template-gallery";

export const projectFormats = [
  { value: "9:16", label: "9:16 · Вертикальный" },
  { value: "16:9", label: "16:9 · Горизонтальный" },
] as const;

function ProjectBackdrop() {
  const scene = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const layer = scene.current;
    const surface = layer?.parentElement;
    if (!layer || !surface) return;
    const motion = window.matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)");
    function move(event: PointerEvent) {
      if (!motion.matches || event.pointerType === "touch") return;
      const bounds = surface!.getBoundingClientRect();
      layer!.style.setProperty(
        "--shift-x",
        ((event.clientX - bounds.left) / bounds.width - 0.5) * 32 + "px",
      );
      layer!.style.setProperty(
        "--shift-y",
        ((event.clientY - bounds.top) / bounds.height - 0.5) * 24 + "px",
      );
    }
    function reset() {
      layer!.style.removeProperty("--shift-x");
      layer!.style.removeProperty("--shift-y");
    }
    surface.addEventListener("pointermove", move);
    surface.addEventListener("pointerleave", reset);
    motion.addEventListener("change", reset);
    return () => {
      surface.removeEventListener("pointermove", move);
      surface.removeEventListener("pointerleave", reset);
      motion.removeEventListener("change", reset);
    };
  }, []);

  return (
    <div ref={scene} className="launch-scene" aria-hidden="true">
      <div className="launch-engraving" />
      <ProjectBeams />
      <div className="launch-film">
        <div className="launch-film-track">
          {[0, 1].map((copy) => (
            <div key={copy} className="launch-film-sequence">
              {["light-leak-cinema", "liquid-hero", "glitch-title", "bold-poster"].map((frame) => (
                <img
                  key={frame}
                  src={`/project-template-previews/${frame}-1920.webp`}
                  alt=""
                  draggable={false}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      {["lens", "slate", "audio", "frame"].map((asset) => (
        <div key={asset} className={`launch-object launch-object-${asset}`}>
          <img alt="" draggable={false} src={`/studio-loader/${asset}.webp`} />
        </div>
      ))}
    </div>
  );
}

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
  const [template, setTemplate] = useState<ProjectTemplateSelection>();
  const pathInput = useRef<HTMLInputElement>(null);
  const options: NewProjectOptions = {
    format,
    template: template?.template.id,
    templateConfig: template?.config,
  };
  const opening = pending === "project";

  useEffect(() => {
    if (manual) pathInput.current?.focus();
  }, [manual]);

  return (
    <section className={compact ? "space-y-5" : "project-launch"}>
      {!compact && <ProjectBackdrop />}
      <div className={compact ? undefined : "project-launch-controls"}>
        {!compact && (
          <div className="project-launch-heading">
            <FolderOpen className="launch-folder-mark" aria-hidden="true" />
            <h1>Открыть проект</h1>
            <p>Выберите папку проекта или начните с пустой.</p>
          </div>
        )}
        {compact && <h3 className="mb-2.5 text-sm font-semibold">Папка проекта</h3>}
        <div className={compact ? "grid gap-2 sm:grid-cols-2" : "project-launch-actions"}>
          <ActionButton
            intent="primary"
            disabled={Boolean(pending)}
            onClick={() => onChoose(options)}
            className="min-h-10"
          >
            {compact && <FolderOpen aria-hidden="true" className="size-4" />} Выбрать папку
            {!compact && <ArrowRight aria-hidden="true" className="size-4" />}
          </ActionButton>
          <ActionButton
            intent={compact ? "secondary" : "quiet"}
            disabled={opening}
            aria-expanded={manual}
            aria-controls="manual-project-path"
            className="min-h-10"
            onClick={() => {
              onCancel();
              setManual(!manual);
            }}
          >
            <SquareTerminal aria-hidden="true" className="size-4" /> Ввести путь вручную
          </ActionButton>
        </div>
        <div
          id="manual-project-path"
          className={compact ? undefined : "col-span-full"}
          hidden={!manual}
        >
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
        <div
          className={
            compact
              ? "mt-5 rounded-lg border border-edge bg-canvas/60 p-3"
              : "project-launch-options"
          }
        >
          <h3 className="mb-2.5 text-sm font-semibold">Новый проект</h3>
          <div className={compact ? "flex flex-wrap items-center gap-2" : "launch-project-fields"}>
            {compact ? (
              <StudioSelect
                label="Формат нового проекта"
                value={format}
                onChange={setFormat}
                options={projectFormats}
              />
            ) : (
              <fieldset className="launch-format">
                <legend>Формат кадра</legend>
                <div className="launch-ratios">
                  {projectFormats.map((item) => (
                    <label key={item.value}>
                      <input
                        type="radio"
                        name="launch-format"
                        value={item.value}
                        checked={format === item.value}
                        onChange={() => setFormat(item.value)}
                        aria-label={item.label}
                      />
                      <i aria-hidden="true" />
                      {item.value}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <div className={compact ? undefined : "launch-template"}>
              {!compact && <span>Шаблон</span>}
              <ProjectTemplateGallery
                disabled={Boolean(pending)}
                format={format}
                selected={template}
                onSelect={setTemplate}
              />
            </div>
          </div>
        </div>
        {pending && (
          <div className="col-span-full mt-4 flex flex-wrap items-center gap-2 rounded-md border border-edge bg-raised px-3 py-2">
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
          <p role="alert" className="col-span-full mt-4 flex items-start gap-2 text-sm text-danger">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {problem}
          </p>
        )}
      </div>
      {folders.length > 0 && (
        <div
          className={
            compact ? "border-t border-edge pt-4" : "border-t border-edge pt-5 lg:col-span-2"
          }
        >
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Clock3 aria-hidden="true" className="size-4 text-subtle" /> Недавние проекты
          </h2>
          <ul className={`mt-3 grid gap-2 ${compact ? "" : "sm:grid-cols-2"}`}>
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
