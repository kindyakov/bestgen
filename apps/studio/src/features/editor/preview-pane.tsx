"use client";

import { HyperframesLoader, type HyperframesPlayer } from "@bestgen/hyperframes/player";
import { useElementPicker } from "@bestgen/hyperframes/canvas";
import { AlertCircle, MousePointer2, Monitor } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { reportPreviewReady, type OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import { usePlayerStore } from "@bestgen/hyperframes/timeline";
import { CanvasHandles } from "./canvas-handles";
import { CanvasProperties } from "./canvas-properties";
import { CanvasTextEditor } from "./canvas-text-editor";
import { PlaybackControls } from "./playback-controls";
import { previewFrameUrl, seekPreview, waitForSeek } from "./preview-frame";

const defaultRatio = 9 / 16;
const initialPlayback = { ready: false, time: 0, duration: 0, paused: true, ratio: defaultRatio };
const playerLoadError = "Композиция не загрузилась в плеере. Попробуйте обновить превью.";
const playbackEvents = ["durationchange", "timeupdate", "play", "pause", "ended"];

function loadPlayer(
  host: HTMLDivElement,
  element: HyperframesPlayer,
  source: string,
  signal: AbortSignal,
) {
  const listeners = new AbortController();
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const ready = () => {
      if (element.ready && Number.isFinite(element.duration) && element.duration > 0) resolve();
    };
    for (const event of ["ready", "durationchange", "timeupdate"]) {
      element.addEventListener(event, ready, { signal: listeners.signal });
    }
    element.addEventListener("error", () => reject(new Error(playerLoadError)), {
      signal: listeners.signal,
    });
    signal.addEventListener("abort", () => reject(signal.reason), { signal: listeners.signal });
    element.setAttribute("src", source);
    host.append(element);
    ready();
  }).finally(() => listeners.abort());
}

export function PreviewPane({
  project: latestProject,
  attempt,
  onUpdated,
  audio,
  onPlayer,
  onStartupPart,
  actions,
}: {
  project: OpenProject;
  attempt: number;
  onUpdated: (project: OpenProject) => void;
  audio: { current: { volume: number; muted: boolean } };
  onPlayer?: (player: HyperframesPlayer | null) => void;
  onStartupPart: (part: "preview") => void;
  actions?: ReactNode;
}) {
  const [properties, setProperties] = useState(false);
  const [gestureError, setGestureError] = useState("");
  const [textEdit, setTextEdit] = useState<{
    id?: string;
    hfId?: string;
    text: string;
    project: OpenProject;
    attempt: number;
  }>();
  const project = textEdit?.project ?? latestProject;
  const source = project.previewUrl;
  const { projectId, revision } = project;
  const version = `${revision}/${textEdit?.attempt ?? attempt}`;
  const [load, setLoad] = useState<{
    version: string;
    phase: "player" | "ready" | "failed";
    message?: string;
  }>();
  const phase = load?.version === version ? load.phase : "player";
  const updating = phase !== "ready";
  const frame = useRef<HTMLIFrameElement>(null);
  const picker = useElementPicker(frame);
  const selected = picker.pickedElement;
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<HyperframesPlayer | null>(null);
  const frozen = useRef<{ player: HyperframesPlayer; resume: boolean } | null>(null);
  const textRequest = useRef<{ id: string; version: string }>(null);
  const [playback, setPlayback] = useState(initialPlayback);
  const [sound, setSound] = useState(() => audio.current);

  function changeSound(next: typeof sound) {
    audio.current = next;
    if (player.current) {
      player.current.volume = next.volume / 100;
      player.current.muted = next.muted;
    }
    setSound(next);
  }

  const restoreSelection = useEffectEvent((nextFrame: HTMLIFrameElement) => {
    const target = selected && {
      id: selected.id,
      hfId: selected.dataAttributes["data-hf-id"],
    };
    if (selected) picker.clearPick();
    if (target)
      nextFrame.contentWindow?.postMessage(
        { type: "bestgen:restore-selection", id: target.id, hfId: target.hfId },
        "*",
      );
  });

  useEffect(
    () => () => {
      if (player.current && !player.current.paused) player.current.pause();
      player.current?.remove();
      player.current = null;
      frame.current = null;
      onPlayer?.(null);
    },
    [onPlayer],
  );

  useEffect(() => {
    const host = container.current;
    if (!host) return;
    const request = new AbortController();
    let pending: HyperframesPlayer | undefined;

    const releasePrevious = () => {
      const held = frozen.current;
      frozen.current = null;
      if (held?.resume && player.current === held.player) held.player.play();
    };

    async function preparePlayer(target: HTMLDivElement) {
      setLoad({ version, phase: "player" });
      const loadingAt = performance.now();
      const { HyperframesPlayer } = await import("@bestgen/hyperframes/player");
      request.signal.throwIfAborted();
      const element = new HyperframesPlayer();
      pending = element;
      element.className = "absolute inset-0 block size-full";
      element.style.opacity = "0";
      element.inert = true;
      element.setAttribute("sandbox-origin", "opaque");
      element.setAttribute("src-carries-runtime", "");
      element.setAttribute("disable-click-to-play", "");
      element.volume = audio.current.volume / 100;
      element.muted = audio.current.muted;
      const loading = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]);
      await loadPlayer(target, element, previewFrameUrl(source, window.location.origin), loading);
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]);
      const nextFrame = element.iframeElement;

      const previous = player.current;
      let time = 0;
      if (previous) {
        frozen.current = { player: previous, resume: !previous.paused };
        previous.pause();
        do {
          time = Math.min(element.duration, previous.currentTime);
          if (time === 0 && element.currentTime === 0) break;
          element.seek(time);
          await waitForSeek(nextFrame, time, signal);
          const latest = Math.min(element.duration, previous.currentTime);
          if (Math.abs(latest - time) <= 0.08) break;
        } while (!signal.aborted);
      }
      signal.throwIfAborted();

      const update = () => {
        if (player.current !== element) return;
        const ratio = element.compositionWidth / element.compositionHeight;
        setPlayback({
          ready: true,
          time: Math.min(element.duration, Math.max(0, element.currentTime)),
          duration: element.duration,
          paused: frozen.current?.player === element ? !frozen.current.resume : element.paused,
          ratio: Number.isFinite(ratio) && ratio > 0 ? ratio : defaultRatio,
        });
      };
      for (const event of playbackEvents) element.addEventListener(event, update);
      element.addEventListener("error", () => {
        if (!request.signal.aborted && player.current === element)
          setLoad({ version, phase: "failed", message: playerLoadError });
      });

      const wasPlaying = frozen.current?.resume;
      frozen.current = null;
      element.volume = audio.current.volume / 100;
      element.muted = audio.current.muted;
      element.style.removeProperty("opacity");
      element.inert = false;
      player.current = element;
      frame.current = nextFrame;
      pending = undefined;
      previous?.remove();
      onPlayer?.(element);
      update();
      if (wasPlaying && time < element.duration) element.play();
      setLoad({ version, phase: "ready" });
      reportPreviewReady(projectId, revision, Math.round(performance.now() - loadingAt));
      onStartupPart("preview");
      usePlayerStore.getState().markPreviewBooted();
      restoreSelection(nextFrame);
    }

    async function replacePreview(target: HTMLDivElement) {
      try {
        await preparePlayer(target);
      } catch (error) {
        if (request.signal.aborted || !player.current || !pending) throw error;
        // A failed navigation leaves the old revision visible. Retry once with
        // a fresh iframe, without resuming an obsolete or detached player.
        pending.remove();
        pending = undefined;
        releasePrevious();
        await preparePlayer(target);
      }
    }

    void replacePreview(host).catch((error: unknown) => {
      pending?.remove();
      if (request.signal.aborted) return;
      releasePrevious();
      setLoad({
        version,
        phase: "failed",
        message:
          error instanceof Error && error.name !== "TimeoutError" ? error.message : playerLoadError,
      });
      onStartupPart("preview");
    });

    return () => {
      request.abort();
      releasePrevious();
      pending?.remove();
    };
  }, [source, projectId, revision, version, onPlayer, onStartupPart, audio]);

  useEffect(() => {
    player.current?.toggleAttribute("interactive", !updating && picker.isPickMode && !selected);
  }, [picker.isPickMode, selected, updating]);

  const receiveText = useEffectEvent((event: MessageEvent) => {
    const request = textRequest.current;
    const { data } = event;
    if (
      updating ||
      !request ||
      request.version !== version ||
      event.source !== frame.current?.contentWindow ||
      data?.type !== "bestgen:canvas-text" ||
      data.requestId !== request.id
    )
      return;
    textRequest.current = null;
    const id = typeof data.id === "string" && data.id ? data.id : undefined;
    const hfId = typeof data.hfId === "string" && data.hfId ? data.hfId : undefined;
    if ((!id && !hfId) || typeof data.text !== "string" || data.text.length > 8000) return;
    player.current?.pause();
    picker.disablePick();
    picker.clearPick();
    setProperties(false);
    setTextEdit({ id, hfId, text: data.text, project, attempt });
  });
  useEffect(() => {
    const listener = (event: MessageEvent) => receiveText(event);
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, []);

  return (
    <section
      aria-label="Предпросмотр композиции"
      className="relative flex flex-col overflow-hidden rounded-xl border border-edge bg-panel lg:min-h-0 lg:flex-1"
    >
      <div className="flex min-h-11 shrink-0 items-center justify-between gap-3 border-b border-edge px-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Monitor aria-hidden="true" className="size-4 text-subtle" /> Предпросмотр
        </h2>
        <div className="flex items-center gap-1">
          <ActionButton
            intent={selected || picker.isPickMode ? "primary" : "quiet"}
            disabled={!playback.ready || updating}
            aria-pressed={Boolean(selected || picker.isPickMode)}
            onClick={() => {
              if (selected || picker.isPickMode) {
                picker.disablePick();
                picker.clearPick();
                setProperties(false);
              } else {
                player.current?.pause();
                picker.enablePick();
              }
            }}
          >
            <MousePointer2 aria-hidden className="size-4" /> Править кадр
          </ActionButton>
          {selected && !updating && (
            <ActionButton aria-expanded={properties} onClick={() => setProperties(!properties)}>
              Свойства
            </ActionButton>
          )}
          {actions}
        </div>
      </div>
      <div className="relative grid min-h-44 place-items-center overflow-hidden bg-monitor p-2 sm:p-3 lg:min-h-0 lg:flex-1 lg:[container-type:size]">
        <div
          className="relative col-start-1 row-start-1 w-full max-w-[calc(clamp(13rem,47svh,39rem)*var(--preview-ratio))] [aspect-ratio:var(--preview-ratio)] overflow-hidden rounded-sm bg-black lg:w-[min(100cqw,calc(100cqh*var(--preview-ratio)))] lg:max-w-none"
          style={{ "--preview-ratio": playback.ratio } as CSSProperties}
        >
          <div
            className="absolute inset-0"
            ref={container}
            tabIndex={-1}
            onDoubleClick={(event) => {
              const iframe = frame.current;
              if (!iframe || updating || textEdit) return;
              const rect = iframe.getBoundingClientRect();
              if (!rect.width || !rect.height) return;
              const x = ((event.clientX - rect.left) * iframe.clientWidth) / rect.width;
              const y = ((event.clientY - rect.top) * iframe.clientHeight) / rect.height;
              if (x < 0 || y < 0 || x >= iframe.clientWidth || y >= iframe.clientHeight) return;
              const id = crypto.randomUUID();
              textRequest.current = { id, version };
              iframe.contentWindow?.postMessage(
                { type: "bestgen:find-canvas-text", requestId: id, x, y },
                "*",
              );
            }}
          />
          {selected && !updating && (
            <CanvasHandles
              frame={frame}
              picked={selected}
              project={project}
              onError={setGestureError}
              onUpdated={onUpdated}
            />
          )}
        </div>
        {textEdit && !updating && (
          <CanvasTextEditor
            target={{ id: textEdit.id, hfId: textEdit.hfId }}
            text={textEdit.text}
            conflict={project.revision !== latestProject.revision}
            project={project}
            onClose={() => {
              setTextEdit(undefined);
              container.current?.focus({ preventScroll: true });
            }}
            onUpdated={onUpdated}
          />
        )}
        {playback.ready && phase === "player" && (
          <div
            role="status"
            className="pointer-events-none absolute start-3 top-3 z-10 rounded-lg border border-edge bg-panel px-3 py-2 text-sm text-ink shadow-lg"
          >
            Обновляем предпросмотр…
          </div>
        )}
        {!playback.ready && phase === "player" && (
          <div className="pointer-events-none col-start-1 row-start-1 self-center justify-self-center text-white">
            <HyperframesLoader title="Загружаем предпросмотр…" size={36} />
          </div>
        )}
        {phase === "failed" && (
          <div
            role="alert"
            className="absolute start-3 top-3 z-10 flex max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-lg border border-edge bg-panel px-3 py-2 text-sm text-danger shadow-lg"
          >
            <AlertCircle aria-hidden="true" className="size-4 shrink-0" />
            {load?.message}
          </div>
        )}
      </div>
      {gestureError && (
        <p role="alert" className="absolute bottom-14 left-3 z-20 rounded bg-panel p-2 text-danger">
          {gestureError}
        </p>
      )}
      {selected && properties && !updating && (
        <div className="absolute top-12 right-2 z-30 w-[min(22rem,95%)] rounded-lg border border-edge bg-panel shadow-xl">
          <CanvasProperties
            key={selected.selector}
            selection={selected}
            project={project}
            onClose={() => {
              setProperties(false);
            }}
            onUpdated={onUpdated}
          />
        </div>
      )}
      {playback.ready ? (
        <PlaybackControls
          {...playback}
          {...sound}
          onVolume={(volume) => changeSound({ volume, muted: false })}
          onMute={() =>
            changeSound({
              volume: sound.volume || 100,
              muted: sound.volume > 0 && !sound.muted,
            })
          }
          onToggle={() => {
            const element = player.current;
            if (selected || picker.isPickMode) {
              picker.disablePick();
              picker.clearPick();
              setProperties(false);
            }
            if (selected) picker.clearPick();
            if (frozen.current) {
              frozen.current.resume = !frozen.current.resume;
              const paused = !frozen.current.resume;
              setPlayback((value) => ({ ...value, paused }));
            } else if (element?.paused) element.play();
            else element?.pause();
          }}
          onSeek={(seconds) => {
            seekPreview(player.current, seconds);
            setPlayback((state) => ({ ...state, time: seconds }));
          }}
        />
      ) : (
        <div className="h-13 shrink-0 border-t border-edge" aria-hidden="true" />
      )}
    </section>
  );
}
