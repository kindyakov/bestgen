import { Clapperboard, Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { readSceneTimings } from "@/shared/api/timeline";
import { ActionButton } from "@/shared/ui/action-button";
import { useCompositionPlayer } from "@/shared/ui/use-composition-player";
import { Progress, ProgressIndicator, ProgressLabel, ProgressTrack } from "@ui-sdk/react/progress";
import { previewFrameUrl } from "../../../editor/preview-frame";
import type { StoryboardProject } from "../surface/surface-interaction";

export function StoryboardProgress({ label, value }: { label: string; value?: number }) {
  return (
    <Progress value={value ?? null} className="grid gap-2 text-xs font-medium text-subtle">
      <div className="flex items-center justify-between gap-2">
        <ProgressLabel>{label}</ProgressLabel>
        {value !== undefined && (
          <span className="font-semibold text-ink tabular-nums">{value}%</span>
        )}
      </div>
      <ProgressTrack className="h-1.5 overflow-hidden rounded-full bg-control-hover">
        <ProgressIndicator className="h-full rounded-full bg-focus data-indeterminate:w-full data-indeterminate:opacity-40" />
      </ProgressTrack>
    </Progress>
  );
}

export function StoryboardPreview({
  project,
  sceneId,
  title,
  sample,
  open,
  onOpenChange,
}: {
  project?: StoryboardProject;
  sceneId: string;
  title: string;
  sample?: { text: string; color: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <figure className="grid gap-3 rounded-xl border border-edge bg-canvas p-3">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-medium">
          <Clapperboard size={15} aria-hidden="true" />
          {title}
        </span>
        <ActionButton
          className="min-h-8! text-xs!"
          intent="quiet"
          aria-label={`${open ? "Закрыть" : "Открыть"} превью ${title}`}
          aria-expanded={open}
          onClick={() => onOpenChange(!open)}
        >
          {open ? "Закрыть превью" : "Открыть превью"}
        </ActionButton>
      </figcaption>
      {open &&
        (sample ? (
          <div
            className="grid aspect-video place-items-center rounded-lg text-center text-lg font-semibold text-white"
            style={{ backgroundColor: sample.color }}
          >
            {sample.text}
          </div>
        ) : project ? (
          <VariantScenePreview key={project.revision} project={project} sceneId={sceneId} />
        ) : (
          <p role="status" className="text-xs text-subtle">
            Предпросмотр сцены недоступен.
          </p>
        ))}
    </figure>
  );
}

function VariantScenePreview({
  project,
  sceneId,
}: {
  project: StoryboardProject;
  sceneId: string;
}) {
  const { projectId, revision, previewUrl } = project;
  const [bounds, setBounds] = useState<{ start: number; end: number } | null>();
  useEffect(() => {
    let current = true;
    void readSceneTimings({ projectId, revision }).then(
      (scenes) => {
        if (!current) return;
        const scene = scenes.find(({ id }) => id === sceneId);
        setBounds(
          scene && scene.duration > 0
            ? { start: scene.startTime, end: scene.startTime + scene.duration }
            : null,
        );
      },
      () => {
        if (current) setBounds(null);
      },
    );
    return () => {
      current = false;
    };
  }, [projectId, revision, sceneId]);

  if (bounds === undefined) return <StoryboardProgress label="Загрузка сцены…" />;
  if (bounds === null)
    return (
      <p role="status" className="text-xs text-subtle">
        Предпросмотр сцены недоступен.
      </p>
    );
  return <ScenePlayer url={previewUrl} {...bounds} />;
}

function ScenePlayer({ url, start, end }: { url: string; start: number; end: number }) {
  const source = previewFrameUrl(url, window.location.origin);
  const { host, status, player, playing } = useCompositionPlayer(source, { range: { start, end } });
  return (
    <div className="grid min-w-0 gap-1.5">
      {status === "loading" && <StoryboardProgress label="Загрузка кадра…" />}
      {status === "error" && (
        <p role="status" className="text-xs text-subtle">
          Предпросмотр сцены недоступен.
        </p>
      )}
      <span
        ref={host}
        className="relative block aspect-video overflow-hidden rounded bg-canvas"
        hidden={status === "error"}
      />
      {status === "ready" && (
        <ActionButton
          className="h-8 w-fit"
          intent="quiet"
          aria-label={playing ? "Пауза предпросмотра" : "Воспроизвести сцену"}
          onClick={() => (playing ? player.current?.pause() : player.current?.play())}
        >
          {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
          {playing ? "Пауза" : "Воспроизвести"}
        </ActionButton>
      )}
    </div>
  );
}
