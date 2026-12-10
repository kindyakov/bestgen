import type { HyperframesPlayer } from "@bestgen/hyperframes/player";
import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { ArrowLeft, LayoutTemplate, Pause, Play, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import {
  type ProjectFormat,
  type ProjectTemplate,
  type ProjectTemplateConfig,
  type ProjectTemplateSelection,
  requestProjectTemplates,
} from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import { ProjectTemplateFields } from "./project-template-fields";

const defaultConfig: ProjectTemplateConfig = {};

export function ProjectTemplateGallery({
  disabled,
  format,
  selected,
  onSelect,
}: {
  disabled: boolean;
  format: ProjectFormat;
  selected?: ProjectTemplateSelection;
  onSelect: (selection: ProjectTemplateSelection) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={<ActionButton />}
        disabled={disabled}
        aria-label={
          selected ? `Выбрать шаблон, текущий ${selected.template.name}` : "Выбрать шаблон"
        }
      >
        <LayoutTemplate aria-hidden="true" className="size-4 shrink-0" />
        <span>{selected ? `Шаблон: ${selected.template.name}` : "Выбрать шаблон"}</span>
      </DialogTrigger>
      <DialogContent
        data-studio-overlay
        className="fixed inset-0 z-50 m-auto flex h-fit max-h-[90svh] w-[min(74rem,calc(100vw-1.5rem))] transform-none flex-col gap-0 overflow-hidden rounded-xl border border-edge bg-panel px-4 pt-2 pb-4 text-ink shadow-2xl sm:px-6 sm:pb-6"
      >
        <div className="mb-2 flex shrink-0 items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <DialogTitle className="text-lg leading-tight font-semibold tracking-tight">
              Шаблоны проектов
            </DialogTitle>
            <span className="text-sm text-subtle">{format}</span>
          </div>
          <DialogClose render={<ActionButton intent="quiet" />} aria-label="Закрыть галерею">
            <X aria-hidden="true" className="size-4" />
          </DialogClose>
        </div>
        {open && <TemplateChoices format={format} selected={selected} onSelect={onSelect} />}
      </DialogContent>
    </Dialog>
  );
}

function TemplateChoices({
  format,
  selected,
  onSelect,
}: {
  format: ProjectFormat;
  selected?: ProjectTemplateSelection;
  onSelect: (selection: ProjectTemplateSelection) => void;
}) {
  const [choice, setChoice] = useState<ProjectTemplate>();
  const [hovered, setHovered] = useState<ProjectTemplate["id"]>();
  const [drafts, setDrafts] = useState<
    Partial<Record<ProjectTemplate["id"], ProjectTemplateConfig>>
  >(() => (selected ? { [selected.template.id]: selected.config } : {}));
  const [templates, setTemplates] = useState<ProjectTemplate[]>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const id = useId();
  const lastCard = useRef<ProjectTemplate["id"] | null>(null);
  const backButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const request = new AbortController();
    void requestProjectTemplates(request.signal)
      .then(setTemplates)
      .catch(() => {
        if (!request.signal.aborted) setError("Не удалось загрузить шаблоны.");
      });
    return () => request.abort();
  }, [attempt]);

  useEffect(() => {
    if (choice) backButton.current?.focus();
    else if (lastCard.current) document.getElementById(`${id}-${lastCard.current}`)?.focus();
  }, [choice, id]);

  if (error) {
    return (
      <div className="flex items-center justify-between gap-3">
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
        <ActionButton
          onClick={() => {
            setError("");
            setAttempt(attempt + 1);
          }}
        >
          Повторить
        </ActionButton>
      </div>
    );
  }
  if (!templates)
    return (
      <p role="status" className="text-sm text-subtle">
        Загружаем шаблоны…
      </p>
    );

  if (choice) {
    return (
      <div className="min-h-0 overflow-y-auto p-1">
        <ActionButton
          ref={backButton}
          aria-label="К шаблонам"
          intent="quiet"
          className="mb-3"
          onClick={() => setChoice(undefined)}
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          <span>К шаблонам</span>
        </ActionButton>
        <TemplateDetails
          key={choice.previewUrls[format]}
          template={choice}
          format={format}
          config={drafts[choice.id] ?? defaultConfig}
          onChange={(config) => setDrafts((old) => ({ ...old, [choice.id]: config }))}
          onSelect={onSelect}
        />
      </div>
    );
  }

  const portrait = format === "9:16";
  return (
    <div className="min-h-0 overflow-y-auto p-1">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 lg:gap-4">
        {templates.map((item) => (
          <Button
            id={`${id}-${item.id}`}
            key={item.id}
            aria-label={item.name}
            aria-current={item.id === selected?.template.id ? true : undefined}
            onClick={() => {
              lastCard.current = item.id;
              setHovered(undefined);
              setChoice(item);
            }}
            className="group flex h-full w-full min-w-0 cursor-pointer flex-col items-stretch justify-start gap-0 overflow-hidden rounded-xl border border-edge bg-raised p-0 text-left whitespace-normal text-ink hover:border-focus hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus aria-[current=true]:border-focus"
          >
            <span
              onPointerEnter={(event) => {
                if (
                  event.pointerType === "mouse" &&
                  !window.matchMedia("(prefers-reduced-motion: reduce)").matches
                )
                  setHovered(item.id);
              }}
              onPointerLeave={() => setHovered(undefined)}
              className={`relative block w-full overflow-hidden bg-[#161519] ${portrait ? "aspect-[4/5]" : "aspect-video"}`}
            >
              <img
                src={item.posterUrls[format]}
                alt=""
                decoding="async"
                className="absolute inset-0 size-full object-contain"
              />
              {hovered === item.id && (
                <TemplateHoverPreview
                  key={item.previewUrls[format]}
                  source={item.previewUrls[format]}
                />
              )}
              <span
                className="absolute right-2 bottom-2 grid size-8 place-items-center rounded-full bg-black/70 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                aria-hidden="true"
              >
                <Play className="size-3.5 fill-current" />
              </span>
            </span>
            <span className="block min-w-0 px-3 py-2.5 sm:p-3">
              <span className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                <span className="text-sm font-semibold">{item.name}</span>
                <span className="text-xs font-normal text-subtle">{item.duration} с</span>
              </span>
              <span className="mt-1 line-clamp-2 text-xs leading-5 font-normal text-subtle">
                {item.description}
              </span>
            </span>
          </Button>
        ))}
      </div>
    </div>
  );
}

function TemplateDetails({
  template,
  format,
  config,
  onChange,
  onSelect,
}: {
  template: ProjectTemplate;
  format: ProjectFormat;
  config: ProjectTemplateConfig;
  onChange: (config: ProjectTemplateConfig) => void;
  onSelect: (selection: ProjectTemplateSelection) => void;
}) {
  const base = template.previewUrls[format];
  const customized = Boolean(config.values || config.logo);
  const requested = customized
    ? `${base}&${new URLSearchParams({ config: JSON.stringify(config) })}`
    : base;
  const [preview, setPreview] = useState({ requested: base, source: base, error: "" });
  const [scene, setScene] = useState("1");
  const [focusScene, setFocusScene] = useState(false);
  const seekAt = focusScene
    ? template.fields.find((field) => String(field.scene) === scene)?.startTime
    : undefined;
  const updating = customized && preview.requested !== requested;
  const error = customized && !updating ? preview.error : "";

  useEffect(() => {
    if (requested === base) return;
    const request = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(requested, { signal: request.signal, cache: "no-store" });
        if (!response.ok) {
          const issue = await response.json().catch(() => undefined);
          throw new Error(issue?.message ?? "Не удалось обновить превью.");
        }
        await response.body?.cancel();
        if (!request.signal.aborted) setPreview({ requested, source: requested, error: "" });
      } catch (reason) {
        if (!request.signal.aborted)
          setPreview((last) => ({
            ...last,
            requested,
            error: reason instanceof Error ? reason.message : "Не удалось обновить превью.",
          }));
      }
    }, 240);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [base, requested]);

  const source = customized ? preview.source : base;
  return (
    <div className="grid items-start gap-4 md:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)] md:gap-6">
      <TemplatePreview key={source} template={template} source={source} seekAt={seekAt} />
      <div className="grid min-w-0 gap-4 rounded-xl border border-edge bg-raised p-4 sm:p-5">
        <div className="grid gap-1">
          <h3 className="text-xl font-semibold tracking-tight">{template.name}</h3>
          <p className="text-sm leading-5 text-subtle">{template.description}</p>
        </div>
        <ProjectTemplateFields
          template={template}
          config={config}
          scene={scene}
          onScene={(value) => {
            setScene(value);
            setFocusScene(true);
          }}
          onChange={(value) => {
            setFocusScene(true);
            onChange(value);
          }}
        />
        {updating && (
          <p role="status" className="text-xs text-subtle">
            Обновляем превью…
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <DialogClose
            render={<ActionButton intent="primary" />}
            disabled={updating || Boolean(error)}
            onClick={() => onSelect({ template, config })}
          >
            Использовать шаблон
          </DialogClose>
          {customized && (
            <ActionButton intent="quiet" onClick={() => onChange(defaultConfig)}>
              Вернуть пример
            </ActionButton>
          )}
        </div>
        <p className="text-xs leading-5 text-subtle">Шаблон применяется при выборе пустой папки.</p>
      </div>
    </div>
  );
}

function useTemplatePlayer(source: string, hover = false) {
  const host = useRef<HTMLSpanElement>(null);
  const player = useRef<HyperframesPlayer | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    const request = new AbortController();
    const { signal } = request;
    const timer = window.setTimeout(() => setStatus("error"), 15_000);
    async function prepare() {
      const { HyperframesPlayer } = await import("@bestgen/hyperframes/player");
      if (signal.aborted) return;
      const element = new HyperframesPlayer();
      player.current = element;
      element.className = "absolute inset-0 block size-full";
      element.setAttribute("sandbox-origin", "opaque");
      element.setAttribute("src-carries-runtime", "");
      element.setAttribute("disable-click-to-play", "");
      element.setAttribute("loop", "");
      element.inert = true;
      if (hover) element.setAttribute("muted", "");
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        element.setAttribute("autoplay", "");
      }
      element.addEventListener(
        "ready",
        () => {
          window.clearTimeout(timer);
          setStatus("ready");
        },
        { signal, once: true },
      );
      element.addEventListener(
        "error",
        () => {
          window.clearTimeout(timer);
          setStatus("error");
        },
        { signal },
      );
      element.addEventListener("play", () => setPlaying(true), { signal });
      element.addEventListener("pause", () => setPlaying(false), { signal });
      container?.append(element);
      element.setAttribute("src", source);
    }
    const loadTimer = window.setTimeout(
      () => {
        void prepare().catch(() => {
          window.clearTimeout(timer);
          if (!signal.aborted) setStatus("error");
        });
      },
      hover ? 140 : 0,
    );
    return () => {
      window.clearTimeout(loadTimer);
      window.clearTimeout(timer);
      request.abort();
      player.current?.remove();
      player.current = null;
    };
  }, [source, hover]);

  return { host, player, status, playing };
}

function TemplateHoverPreview({ source }: { source: string }) {
  const { host, playing } = useTemplatePlayer(source, true);
  return (
    <span
      ref={host}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 block ${playing ? "opacity-100" : "opacity-0"}`}
    />
  );
}

function TemplatePreview({
  template,
  source,
  seekAt,
}: {
  template: ProjectTemplate;
  source: string;
  seekAt?: number;
}) {
  const { host, player, status, playing } = useTemplatePlayer(source);
  useEffect(() => {
    if (status === "ready" && seekAt !== undefined) {
      player.current?.pause();
      player.current?.seek(seekAt + 0.05);
    }
  }, [status, player, seekAt]);

  return (
    <div className="min-w-0 self-start overflow-hidden rounded-lg border border-edge bg-raised md:sticky md:top-0">
      <div className="relative h-[min(31rem,40svh)] bg-[#111411] md:h-[min(31rem,52svh)]">
        <span ref={host} aria-hidden="true" className="absolute inset-0 block" />
        {status !== "ready" && (
          <p
            role={status === "error" ? "alert" : "status"}
            className="absolute inset-0 grid place-items-center bg-[#111411] px-4 text-center text-sm text-white"
          >
            {status === "error" ? "Не удалось запустить превью." : "Загружаем превью…"}
          </p>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <p className="text-sm text-subtle">Длительность · {template.duration} с</p>
        <ActionButton
          intent="quiet"
          aria-label={playing ? "Приостановить превью" : "Воспроизвести превью"}
          disabled={status !== "ready"}
          onClick={() => {
            if (player.current?.paused) player.current.play();
            else player.current?.pause();
          }}
        >
          {playing ? (
            <Pause aria-hidden="true" className="size-4" />
          ) : (
            <Play aria-hidden="true" className="size-4" />
          )}
        </ActionButton>
      </div>
    </div>
  );
}
