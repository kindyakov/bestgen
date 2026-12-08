"use client";

import { HyperframesLoader, type HyperframesPlayer } from "@bestgen/hyperframes/player";
import { useElementPicker } from "@bestgen/hyperframes/canvas";
import { MousePointer2, Monitor } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import type { OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import { usePlayerStore } from "@bestgen/hyperframes/timeline";
import { CanvasHandles } from "./canvas-handles";
import { CanvasProperties } from "./canvas-properties";
import { PlaybackControls } from "./playback-controls";

const defaultRatio = 9 / 16;
const initialPlayback = { ready: false, time: 0, duration: 0, paused: true, ratio: defaultRatio };

export function PreviewPane({
  project,
  onUpdated,
  resumeAt,
  resumePick,
  onPlayer,
  actions,
}: {
  project: OpenProject;
  onUpdated: (project: OpenProject) => void;
  resumeAt: { current: number };
  resumePick: { current: { hfId?: string; id: string | null; properties: boolean } | null };
  onPlayer?: (player: HyperframesPlayer | null) => void;
  actions?: ReactNode;
}) {
  const [properties, setProperties] = useState(resumePick.current?.properties ?? false);
  const [gestureError, setGestureError] = useState("");
  const source = project.previewUrl;
  const frame = useRef<HTMLIFrameElement>(null);
  const picker = useElementPicker(frame);
  const selected = picker.pickedElement;
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<HyperframesPlayer | null>(null);
  const [playback, setPlayback] = useState(initialPlayback);
  const [problem, setProblem] = useState("");

  function commitEdit(updated: OpenProject) {
    if (selected && updated.revision !== project.revision) {
      resumeAt.current = player.current?.currentTime ?? 0;
      resumePick.current = {
        id: selected.id,
        hfId: selected.dataAttributes["data-hf-id"],
        properties,
      };
    }
    onUpdated(updated);
  }

  useEffect(() => {
    const host = container.current;
    if (!host) return;
    let active = true;
    const reportError = () =>
      setProblem("Композиция не загрузилась в плеере. Проверьте проект и обновите превью.");
    const timeout = window.setTimeout(reportError, 15000);

    void import("@bestgen/hyperframes/player")
      .then(({ HyperframesPlayer }) => {
        if (!active) return;
        const element = new HyperframesPlayer();
        element.className = "absolute inset-0 block size-full";
        element.setAttribute("sandbox-origin", "opaque");
        element.setAttribute("src-carries-runtime", "");
        element.setAttribute("disable-click-to-play", "");
        let initial = true;
        const update = () => {
          if (element.ready && Number.isFinite(element.duration) && element.duration > 0) {
            clearTimeout(timeout);
            setProblem("");
            if (initial) {
              initial = false;
              usePlayerStore.getState().markPreviewBooted();
              if (resumeAt.current > 0) element.seek(Math.min(element.duration, resumeAt.current));
              resumeAt.current = 0;
              const target = resumePick.current;
              resumePick.current = null;
              if (target)
                element.iframeElement?.contentWindow?.postMessage(
                  {
                    type: "bestgen:restore-selection",
                    id: target.id,
                    hfId: target.hfId,
                  },
                  "*",
                );
            }
            const ratio = element.compositionWidth / element.compositionHeight;
            setPlayback({
              ready: true,
              time: Math.min(element.duration, Math.max(0, element.currentTime)),
              duration: element.duration,
              paused: element.paused,
              ratio: Number.isFinite(ratio) && ratio > 0 ? ratio : defaultRatio,
            });
          }
        };

        for (const event of ["ready", "durationchange", "timeupdate", "play", "pause", "ended"]) {
          element.addEventListener(event, update);
        }
        element.addEventListener("error", reportError);
        player.current = element;
        onPlayer?.(element);
        host.replaceChildren(element);
        frame.current = element.iframeElement;
        element.setAttribute("src", source);
      })
      .catch(() => {
        if (active) reportError();
      });

    return () => {
      active = false;
      clearTimeout(timeout);
      player.current?.remove();
      player.current = null;
      onPlayer?.(null);
    };
  }, [source, onPlayer, resumeAt, resumePick]);

  useEffect(() => {
    player.current?.toggleAttribute("interactive", picker.isPickMode && !selected);
  }, [picker.isPickMode, selected]);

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
            disabled={!playback.ready}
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
          {selected && (
            <ActionButton aria-expanded={properties} onClick={() => setProperties(!properties)}>
              Свойства
            </ActionButton>
          )}
          {actions}
        </div>
      </div>
      <div className="grid min-h-44 place-items-center overflow-hidden bg-monitor p-2 sm:p-3 lg:min-h-0 lg:flex-1 lg:[container-type:size]">
        <div
          className="relative col-start-1 row-start-1 w-full max-w-[calc(clamp(13rem,47svh,39rem)*var(--preview-ratio))] [aspect-ratio:var(--preview-ratio)] overflow-hidden rounded-sm bg-black lg:w-[min(100cqw,calc(100cqh*var(--preview-ratio)))] lg:max-w-none"
          style={{ "--preview-ratio": playback.ratio } as CSSProperties}
        >
          <div className="absolute inset-0" ref={container} />
          {selected && (
            <CanvasHandles
              frame={frame}
              picked={selected}
              project={project}
              onError={setGestureError}
              onUpdated={commitEdit}
            />
          )}
        </div>
        {!playback.ready && !problem && (
          <div className="pointer-events-none col-start-1 row-start-1 self-center justify-self-center text-white">
            <HyperframesLoader title="Загружаем предпросмотр…" size={36} />
          </div>
        )}
      </div>
      {gestureError && (
        <p role="alert" className="absolute bottom-14 left-3 z-20 rounded bg-panel p-2 text-danger">
          {gestureError}
        </p>
      )}
      {selected && properties && (
        <div className="absolute top-12 right-2 z-30 w-[min(22rem,95%)] rounded-lg border border-edge bg-panel shadow-xl">
          <CanvasProperties
            key={selected.selector}
            selection={selected}
            project={project}
            onClose={() => {
              setProperties(false);
            }}
            onUpdated={commitEdit}
          />
        </div>
      )}
      {problem ? (
        <p role="alert" className="px-5 py-4 text-danger">
          {problem}
        </p>
      ) : playback.ready ? (
        <PlaybackControls
          {...playback}
          onToggle={() => {
            const element = player.current;
            if (selected || picker.isPickMode) {
              picker.disablePick();
              picker.clearPick();
              setProperties(false);
            }
            if (selected) picker.clearPick();
            if (element?.paused) element.play();
            else element?.pause();
          }}
          onSeek={(seconds) => {
            player.current?.seek(seconds);
            setPlayback((state) => ({ ...state, time: seconds }));
          }}
        />
      ) : (
        <div className="h-13 shrink-0 border-t border-edge" aria-hidden="true" />
      )}
    </section>
  );
}
