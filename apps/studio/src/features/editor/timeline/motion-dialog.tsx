"use client";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { Input } from "@ui-sdk/react/input";
import { ToolbarButton } from "@ui-sdk/react/toolbar";
import { Blend, Pause, Play, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  readMotionCatalog,
  updateMotion,
  type MotionChange,
  type MotionEffect,
} from "@/shared/api/motion";
import type { OpenProject } from "@/shared/api/projects";
import type { AuthoredClip } from "@/shared/api/timeline";
import { ActionButton } from "@/shared/ui/action-button";
import { StudioSelect } from "@/shared/ui/studio-select";
import { useCompositionPlayer } from "@/shared/ui/use-composition-player";
import { previewFrameUrl } from "../video-preview";

type Props = {
  project: OpenProject;
  scene: AuthoredClip;
  from?: AuthoredClip;
  current?: MotionChange;
  kind: MotionChange["kind"];
  onUpdated: (project: OpenProject) => void;
};

const easings = [
  { value: "linear", label: "Равномерно" },
  { value: "smooth", label: "Плавно" },
  { value: "ease-out", label: "С замедлением" },
] as const;

export function MotionDialog(props: Props) {
  const [open, setOpen] = useState(false);
  const transition = props.kind === "transition";
  const title = transition ? "Переход между сценами" : "Анимация сцены";
  const Icon = transition ? Blend : Sparkles;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        aria-label={title}
        render={
          <ToolbarButton className="inline-flex h-8 items-center gap-1.5 rounded-md border border-edge bg-raised/60 px-2 text-xs font-medium text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-focus" />
        }
      >
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        <span className="whitespace-nowrap">{transition ? "Переход" : "Анимация"}</span>
      </DialogTrigger>
      <DialogContent
        data-studio-overlay
        className="fixed top-1/2 left-1/2 z-50 max-h-[92dvh] w-[min(58rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl border border-edge bg-panel p-0 text-ink shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-edge px-5 py-3">
          <div className="min-w-0">
            <DialogTitle className="text-base font-semibold">{title}</DialogTitle>
            <DialogDescription className="mt-1 truncate text-sm text-subtle">
              {props.from && `${props.from.name} → `}
              {props.scene.name}
            </DialogDescription>
          </div>
          <DialogClose
            aria-label="Закрыть"
            render={<ActionButton intent="quiet" className="size-8 min-h-8 shrink-0 px-0" />}
          >
            <X aria-hidden="true" className="size-4" />
          </DialogClose>
        </header>
        {open && (
          <MotionForm
            {...props}
            onSaved={(project) => {
              setOpen(false);
              props.onUpdated(project);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function MotionForm({
  project,
  scene,
  from,
  current,
  kind,
  onSaved,
}: Props & { onSaved: Props["onUpdated"] }) {
  const [options, setOptions] = useState<MotionEffect[]>();
  const [effect, setEffect] = useState<MotionChange["effect"]>(current?.effect ?? null);
  const [duration, setDuration] = useState(
    current?.duration === undefined ? "" : String(current.duration),
  );
  const [easing, setEasing] = useState<NonNullable<MotionChange["easing"]>>(
    current?.easing ?? "smooth",
  );
  const [draft, setDraft] = useState<{ key: string; url: string }>();
  const [failure, setFailure] = useState<{ key: string; message: string }>();
  const [saving, setSaving] = useState(false);
  const selected = options?.find(({ id }) => id === effect);
  const length = duration ? Number(duration) : (selected?.duration ?? 0.6);
  const invalidDuration = !Number.isFinite(length) || length < 0.1 || length > 5;
  const fromId = from?.id ?? (current?.kind === "transition" ? current.from : "");
  const key = `${effect}/${length}/${easing}`;
  const end = scene.startTime + Math.min(scene.duration, length + (fromId ? 0.45 : 0.6));
  const start = Math.max(0, scene.startTime - (fromId ? 0.42 : 0));

  useEffect(() => {
    let active = true;
    void readMotionCatalog().then(
      (items) => {
        if (active) setOptions(items.filter((item) => item.kind === kind));
      },
      () => {
        if (active) setFailure({ key: "", message: "Каталог анимации недоступен." });
      },
    );
    return () => {
      active = false;
    };
  }, [kind]);

  const change = useMemo<MotionChange>(() => {
    const value = { scene: scene.id, duration: length, easing };
    return kind === "transition"
      ? {
          ...value,
          kind,
          from: fromId,
          effect: effect as Extract<MotionChange, { kind: "transition" }>["effect"],
        }
      : { ...value, kind, effect: effect as Extract<MotionChange, { kind: "preset" }>["effect"] };
  }, [scene.id, length, easing, kind, fromId, effect]);

  useEffect(() => {
    if (invalidDuration || (!selected && effect !== null)) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void updateMotion(project, change, true).then(
        ({ previewUrl }) => {
          if (active) setDraft({ key, url: previewUrl });
        },
        (error) => {
          if (active) setFailure({ key, message: error.message });
        },
      );
    }, 140);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [project, change, key, selected, invalidDuration, effect]);

  const error = failure && (!failure.key || failure.key === key) ? failure.message : undefined;
  const url = draft?.key === key ? draft.url : undefined;
  async function save() {
    setSaving(true);
    try {
      onSaved(await updateMotion(project, change, false));
    } catch (error) {
      setFailure({
        key,
        message: error instanceof Error ? error.message : "Не удалось сохранить анимацию.",
      });
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,1.35fr)_minmax(15rem,1fr)]">
      {url ? (
        <MotionPreview key={url} url={url} start={start} end={end} />
      ) : (
        <div className="grid min-h-56 place-items-center rounded-lg border border-edge bg-canvas text-sm text-subtle md:min-h-80">
          <p role="status">{invalidDuration || error ? "Превью недоступно" : "Готовим превью…"}</p>
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-3">
        {options && (
          <StudioSelect
            label={kind === "transition" ? "Вид перехода" : "Пресет движения"}
            value={effect ?? "none"}
            options={[
              { value: "none", label: "Без эффекта" },
              ...options.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            onChange={(value) => {
              setEffect(value === "none" ? null : (value as MotionChange["effect"]));
              setDuration("");
              setFailure(undefined);
            }}
            className="w-full"
          />
        )}
        {selected && (
          <>
            <p className="text-sm leading-5 text-subtle">{selected.description}</p>
            <label className="grid gap-1 text-xs font-medium text-ink">
              Длительность, с
              <Input
                type="number"
                min={0.1}
                max={5}
                step={0.05}
                value={duration}
                placeholder={String(selected.duration)}
                onValueChange={(value) => {
                  setDuration(value);
                  setFailure(undefined);
                }}
                className="h-9 w-full rounded-md border border-edge bg-canvas px-3 text-sm text-ink"
              />
            </label>
            <StudioSelect
              label="Плавность"
              value={easing}
              options={easings}
              onChange={(value) => {
                setEasing(value);
                setFailure(undefined);
              }}
              className="w-full"
            />
          </>
        )}
        {(invalidDuration || error) && (
          <p role="alert" className="text-sm text-danger">
            {invalidDuration ? "Введите длительность от 0,1 до 5 секунд." : error}
          </p>
        )}
        <ActionButton
          intent="primary"
          className="mt-auto self-end"
          disabled={saving || !url || !!error || invalidDuration || (effect === null && !current)}
          onClick={() => void save()}
        >
          {saving ? "Сохраняем…" : "Применить"}
        </ActionButton>
      </div>
    </div>
  );
}

function MotionPreview({ url, start, end }: { url: string; start: number; end: number }) {
  const source = previewFrameUrl(url, window.location.origin);
  const { host, status, player, playing } = useCompositionPlayer(source, { start, end });
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-edge bg-raised">
      <div
        className="relative h-[min(19rem,44dvh)] bg-[#111411]"
        aria-label="Живое превью анимации"
      >
        <span ref={host} className="absolute inset-0 block" />
        {status !== "ready" && (
          <p
            role={status === "error" ? "alert" : "status"}
            className="absolute inset-0 grid place-items-center text-center text-sm text-white"
          >
            {status === "error" ? "Не удалось проиграть композицию." : "Загружаем превью…"}
          </p>
        )}
      </div>
      <div className="flex justify-end px-3 py-1">
        <ActionButton
          intent="quiet"
          disabled={status !== "ready"}
          aria-label={playing ? "Приостановить превью" : "Воспроизвести превью"}
          onClick={() => (player.current?.paused ? player.current.play() : player.current?.pause())}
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
