"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";

import {
  NumberField,
  Timeline,
  type TimelineElement,
  usePlayerStore,
  zoomTimelineToRange,
} from "@bestgen/hyperframes/timeline";
import type { HyperframesPlayer } from "@bestgen/hyperframes/player";
import { Input } from "@ui-sdk/react/input";
import { Toggle } from "@ui-sdk/react/toggle";
import { Toolbar, ToolbarButton, ToolbarGroup } from "@ui-sdk/react/toolbar";
import { Frame, Magnet, Maximize, Rows3, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useState } from "react";
import type { OpenProject } from "@/shared/api/projects";
import { readTimeline, type TimelineChange, updateTimeline } from "@/shared/api/timeline";
import { ActionButton } from "@/shared/ui/action-button";

export function TimelinePanel({
  project,
  player,
  onUpdated,
  onStartupPart,
}: {
  project: OpenProject;
  player: HyperframesPlayer | null;
  onUpdated: (project: OpenProject) => void;
  onStartupPart: (part: "timeline") => void;
}) {
  const [picked, setPicked] = useState<TimelineElement | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    readTimeline(project)
      .then(({ elements, duration }) => {
        if (!active) return;
        const store = usePlayerStore.getState();
        const tracks = [...new Set(elements.map((clip) => clip.zIndex))].sort(
          (left, right) => left - right,
        );
        const lanes = new Map(tracks.map((track, index) => [track, index]));
        const clips: TimelineElement[] = elements.map((clip) => ({
          id: clip.id,
          hfId: clip.id,
          label: clip.name,
          tag: clip.type === "text" || clip.type === "scene" ? "div" : clip.type,
          start: clip.startTime,
          duration: clip.duration,
          track: lanes.get(clip.zIndex) ?? 0,
          authoredTrack: clip.zIndex,
          playbackStart: clip.playbackStart,
          playbackRate: clip.playbackRate,
          text: clip.content === undefined ? undefined : { value: clip.content },
        }));
        store.setElements(clips);
        store.setDuration(
          duration ||
            elements.reduce(
              (end, element) => Math.max(end, element.startTime + element.duration),
              0,
            ),
        );
        store.setTimelineReady(true);
        setPicked((previous) => clips.find((element) => element.id === previous?.id) ?? null);
      })
      .catch((failure) => {
        if (active) setError(failure.message);
      })
      .finally(() => {
        if (active) onStartupPart("timeline");
      });
    return () => {
      active = false;
    };
  }, [project, onStartupPart]);

  useEffect(() => {
    if (!player) return;
    const sync = () => usePlayerStore.getState().setCurrentTime(player.currentTime);
    player.addEventListener("timeupdate", sync);
    sync();
    return () => player.removeEventListener("timeupdate", sync);
  }, [player]);

  async function save(changes: TimelineChange[]) {
    setSaving(true);
    setError("");
    try {
      onUpdated(await updateTimeline(project, changes));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Сбой сохранения монтажа.");
      throw failure;
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="bestgen-timeline shrink-0 overflow-hidden rounded-xl border border-edge bg-panel"
      aria-label="Таймлайн"
    >
      <header className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-edge px-3 py-1">
        <h3 className="flex shrink-0 items-center gap-2 text-sm font-semibold">
          <Rows3 aria-hidden="true" className="size-4 text-subtle" /> Таймлайн
        </h3>
        <TimelineTools selected={picked} />
      </header>
      <div className="h-44 overflow-hidden lg:h-[clamp(9rem,22svh,15rem)]">
        <Timeline
          showAudioEffects={false}
          showKeyframes={false}
          onSelectElement={setPicked}
          onSeek={(time) => player?.seek(time)}
          onMoveElement={(element, updates) =>
            save([{ id: element.id, startTime: updates.start, duration: element.duration }])
          }
          onMoveElements={(edits, _coalesceKey, operation) =>
            save(
              edits.map(({ element, updates }, index) => ({
                id: element.id,
                startTime: updates.start,
                duration: element.duration,
                ...((operation === "track-insert" ||
                  (operation === "lane-reorder" && index === 0)) && { trackIndex: updates.track }),
              })),
            )
          }
          onResizeElements={(changes) =>
            save(
              changes.map(({ element, start, duration, playbackStart }) => ({
                id: element.id,
                startTime: start,
                duration,
                playbackStart,
              })),
            )
          }
          onResizeElement={(element, updates) =>
            save([
              {
                id: element.id,
                startTime: updates.start,
                duration: updates.duration,
                playbackStart: updates.playbackStart,
              },
            ])
          }
        />
      </div>
      {picked && (
        <Inspector
          key={`${project.revision}/${picked.id}`}
          element={picked}
          saving={saving}
          onSave={(change) => void save([change]).catch(() => undefined)}
        />
      )}
      {error && (
        <p role="alert" className="px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}

function TimelineTools({ selected }: { selected: TimelineElement | null }) {
  const snap = usePlayerStore((state) => state.timelineSnapEnabled);
  const setSnap = usePlayerStore((state) => state.setTimelineSnapEnabled);
  const zoomMode = usePlayerStore((state) => state.zoomMode);
  const zoomPercent = usePlayerStore((state) => state.manualZoomPercent);
  const ready = usePlayerStore((state) => state.timelineReady);
  const control =
    "inline-flex h-7 min-w-7 shrink-0 items-center justify-center gap-1.5 rounded-md px-1.5 text-subtle hover:bg-control-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-focus aria-disabled:cursor-not-allowed aria-disabled:opacity-45 [&_svg]:size-4";
  const shownZoom = zoomMode === "fit" ? 100 : Math.round(zoomPercent);

  function changeZoom(factor: number) {
    const store = usePlayerStore.getState();
    const percent = store.zoomMode === "fit" ? 100 : store.manualZoomPercent;
    store.setManualZoomPercent(percent * factor);
    store.setZoomMode("manual");
  }

  return (
    <Toolbar
      aria-label="Инструменты таймлайна"
      className="flex flex-wrap items-center gap-2 rounded-none border-0 bg-transparent p-0"
    >
      <Tooltip delay={250}>
        <TooltipTrigger
          render={
            <Toggle
              aria-label="Привязка клипов"

              pressed={snap}
              onPressedChange={setSnap}
              className={`${control} h-8 min-w-8 border border-edge bg-raised/60 aria-pressed:border-action/30 aria-pressed:bg-action/12 aria-pressed:text-ink`}
            >
              <Magnet aria-hidden="true" />
            </Toggle>
          }
        />
        <TooltipContent
          side="top"
          sideOffset={8}
          className="z-50 rounded-md border border-edge bg-raised px-2.5 py-1.5 text-xs text-ink"
        >
          {"Привязка краёв клипов"}
        </TooltipContent>
      </Tooltip>
      <ToolbarGroup
        aria-label="Масштаб"
        className="flex items-center rounded-lg border border-edge bg-raised/60 p-0.5"
      >
        <Tooltip delay={250}>
          <TooltipTrigger
            render={
              <ToolbarButton
                aria-label="Уменьшить масштаб"

                disabled={!ready}
                className={control}
                onClick={() => changeZoom(1 / 1.5)}
              >
                <ZoomOut aria-hidden="true" />
              </ToolbarButton>
            }
          />
          <TooltipContent
            side="top"
            sideOffset={8}
            className="z-50 rounded-md border border-edge bg-raised px-2.5 py-1.5 text-xs text-ink"
          >
            {"Уменьшить масштаб"}
          </TooltipContent>
        </Tooltip>
        <span className="min-w-10 text-center font-mono text-xs tabular-nums text-ink">
          {shownZoom}%
        </span>
        <Tooltip delay={250}>
          <TooltipTrigger
            render={
              <ToolbarButton
                aria-label="Увеличить масштаб"

                disabled={!ready}
                className={control}
                onClick={() => changeZoom(1.5)}
              >
                <ZoomIn aria-hidden="true" />
              </ToolbarButton>
            }
          />
          <TooltipContent
            side="top"
            sideOffset={8}
            className="z-50 rounded-md border border-edge bg-raised px-2.5 py-1.5 text-xs text-ink"
          >
            {"Увеличить масштаб"}
          </TooltipContent>
        </Tooltip>
      </ToolbarGroup>
      <Tooltip delay={250}>
        <TooltipTrigger
          render={
            <ToolbarButton
              aria-label="Показать весь таймлайн"

              disabled={!ready}
              className={`${control} h-8 border border-edge bg-raised/60 sm:px-2`}
              onClick={() => usePlayerStore.getState().setZoomMode("fit")}
            >
              <Maximize aria-hidden="true" />
              <span className="hidden text-xs font-medium sm:inline">Весь ролик</span>
            </ToolbarButton>
          }
        />
        <TooltipContent
          side="top"
          sideOffset={8}
          className="z-50 rounded-md border border-edge bg-raised px-2.5 py-1.5 text-xs text-ink"
        >
          {"Показать весь таймлайн"}
        </TooltipContent>
      </Tooltip>
      <Tooltip delay={250}>
        <TooltipTrigger
          render={
            <ToolbarButton
              aria-label="Приблизить выбранный клип"

              disabled={!ready || !selected}
              className={control}
              onClick={() => {
                if (selected)
                  void zoomTimelineToRange(selected.start, selected.start + selected.duration, {
                    smooth: false,
                  });
              }}
            >
              <Frame aria-hidden="true" />
            </ToolbarButton>
          }
        />
        <TooltipContent
          side="top"
          sideOffset={8}
          className="z-50 rounded-md border border-edge bg-raised px-2.5 py-1.5 text-xs text-ink"
        >
          {"Приблизить выбранный клип"}
        </TooltipContent>
      </Tooltip>
    </Toolbar>
  );
}

function Inspector({
  element,
  saving,
  onSave,
}: {
  element: TimelineElement;
  saving: boolean;
  onSave: (change: TimelineChange) => void;
}) {
  const [startTime, setStartTime] = useState(element.start);
  const [duration, setDuration] = useState(element.duration);

  return (
    <form
      className="flex flex-wrap items-end gap-3 border-t border-edge p-3"
      onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const content = values.get("content");
        onSave({
          id: element.id,
          startTime,
          duration,
          ...(typeof content === "string" && { content }),
        });
      }}
    >
      <div className="grid gap-1 text-xs">
        <span>Начало</span>
        <NumberField
          label="Начало, с"
          unit="с"
          min={0}
          step={0.01}
          value={startTime}
          onCommit={setStartTime}
          className="w-22"
        />
      </div>
      <div className="grid gap-1 text-xs">
        <span>Длительность</span>
        <NumberField
          label="Длительность, с"
          unit="с"
          min={0.01}
          step={0.01}
          value={duration}
          onCommit={setDuration}
          className="w-22"
        />
      </div>
      {element.text !== undefined && (
        <label className="grid min-w-32 flex-1 gap-1 text-sm">
          Текст
          <Input
            name="content"
            defaultValue={element.text.value}
            className="rounded-md border border-edge bg-canvas p-2"
          />
        </label>
      )}
      <ActionButton type="submit" disabled={saving}>
        Применить
      </ActionButton>
    </form>
  );
}
