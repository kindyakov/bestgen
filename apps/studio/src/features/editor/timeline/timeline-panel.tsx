"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";

import {
  NumberField,
  Timeline,
  TimelineEditProvider,
  type TimelineElement,
  usePlayerStore,
  zoomTimelineToRange,
} from "@bestgen/hyperframes/timeline";
import type { HyperframesPlayer } from "@bestgen/hyperframes/player";
import { seekPreview } from "../preview-frame";
import { Input } from "@ui-sdk/react/input";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import { Toggle } from "@ui-sdk/react/toggle";
import { Toolbar, ToolbarButton, ToolbarGroup } from "@ui-sdk/react/toolbar";
import {
  AlertCircle,
  Frame,
  Magnet,
  Maximize,
  MessageSquareText,
  Rows3,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { OpenProject } from "@/shared/api/projects";
import type { MotionChange } from "@/shared/api/motion";
import {
  readTimeline,
  type AuthoredClip,
  type TimelineChange,
  updateTimeline,
} from "@/shared/api/timeline";
import { ActionButton } from "@/shared/ui/action-button";
import { MotionDialog } from "./motion-dialog";

export function TimelinePanel({
  project,
  player,
  onUpdated,
  onStartupPart,
  onEditScene,
}: {
  project: OpenProject;
  player: HyperframesPlayer | null;
  onUpdated: (project: OpenProject) => void;
  onStartupPart: (part: "timeline") => void;
  onEditScene: (scene: { id: string; label: string; revision: string }) => void;
}) {
  const [picked, setPicked] = useState<TimelineElement | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [scenes, setScenes] = useState<{
    revision: string;
    clips: AuthoredClip[];
    motion: MotionChange[];
  }>();

  useEffect(() => {
    let active = true;
    readTimeline(project)
      .then(({ elements, duration, motion }) => {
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
          hidden: clip.hidden,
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
        setScenes({
          revision: project.revision,
          clips: elements.filter((clip) => clip.type === "scene"),
          motion: motion ?? [],
        });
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

  async function toggleTrack(track: number, hidden: boolean) {
    if (saving) return;
    const changes = usePlayerStore
      .getState()
      .elements.filter((clip) => clip.track === track && Boolean(clip.hidden) !== hidden)
      .map((clip) => ({ id: clip.id, hidden }));
    if (changes.length) await save(changes).catch(() => undefined);
  }

  const scene =
    scenes?.revision === project.revision
      ? scenes.clips.find((clip) => clip.id === picked?.id)
      : undefined;
  const preset = scenes?.motion.find((item) => item.kind === "preset" && item.scene === scene?.id);
  const transition = scenes?.motion.find(
    (item) => item.kind === "transition" && item.scene === scene?.id,
  );
  const from =
    scene && !scene.hidden
      ? scenes?.clips.find(
          (clip) =>
            clip.id !== scene.id &&
            !clip.hidden &&
            clip.zIndex === scene.zIndex &&
            Math.abs(clip.startTime + clip.duration - scene.startTime) <= 0.001,
        )
      : undefined;

  return (
    <section
      className="bestgen-timeline flex min-w-0 flex-col overflow-hidden rounded-xl border border-edge bg-panel lg:h-full"
      aria-label="Таймлайн"
    >
      <header className="flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-edge px-3 py-1">
        <h3 className="flex shrink-0 items-center gap-2 text-sm font-semibold">
          <Rows3 aria-hidden="true" className="size-4 text-subtle" /> Таймлайн
        </h3>
        <TimelineTools selected={picked}>
          {scene && (
            <ToolbarButton
              aria-label="Править эту сцену"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-edge bg-raised/60 px-2 text-xs font-medium text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-focus"
              onClick={() =>
                onEditScene({
                  id: scene.id,
                  label: scene.name,
                  revision: project.revision,
                })
              }
            >
              <MessageSquareText aria-hidden className="size-4 shrink-0" />
              <span className="whitespace-nowrap">Править эту сцену</span>
            </ToolbarButton>
          )}
          {scene && (
            <MotionDialog
              key={`${project.revision}/${scene.id}/preset`}
              project={project}
              scene={scene}
              current={preset}
              kind="preset"
              onUpdated={onUpdated}
            />
          )}
          {scene && (from || transition) && (
            <MotionDialog
              key={`${project.revision}/${scene.id}/transition`}
              project={project}
              scene={scene}
              from={from}
              current={transition}
              kind="transition"
              onUpdated={onUpdated}
            />
          )}
          <Popover>
            <PopoverTrigger
              disabled={!picked}
              aria-label="Свойства клипа"
              render={
                <ToolbarButton className="inline-flex h-8 items-center gap-1.5 rounded-md border border-edge bg-raised/60 px-2 text-xs font-medium text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-focus data-open:border-action/40 aria-disabled:opacity-45 disabled:opacity-45" />
              }
            >
              <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
              <span className="whitespace-nowrap">Свойства</span>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              align="end"
              sideOffset={8}
              initialFocus="content"
              className="z-50 max-h-[min(70dvh,26rem)] w-[min(22rem,calc(100vw-1.5rem))] overflow-auto rounded-xl border border-edge bg-panel p-0 text-ink shadow-2xl"
            >
              <header className="flex items-start gap-3 border-b border-edge px-4 py-3">
                <div className="min-w-0 flex-1">
                  <PopoverTitle className="text-sm font-semibold">Свойства клипа</PopoverTitle>
                  {picked && (
                    <p className="mt-0.5 truncate text-xs text-subtle" title={picked.label}>
                      {picked.label}
                    </p>
                  )}
                </div>
                <PopoverClose
                  aria-label="Закрыть свойства клипа"
                  render={
                    <ActionButton
                      intent="quiet"
                      className="size-7 min-h-7 shrink-0 px-0 text-subtle"
                    />
                  }
                >
                  <X aria-hidden="true" className="size-3.5" />
                </PopoverClose>
              </header>
              {picked && (
                <Inspector
                  key={`${project.revision}/${picked.id}`}
                  element={picked}
                  saving={saving}
                  onSave={(change) => void save([change]).catch(() => undefined)}
                />
              )}
            </PopoverContent>
          </Popover>
        </TimelineTools>
      </header>
      <div className="relative h-44 overflow-hidden lg:min-h-0 lg:flex-1">
        <TimelineEditProvider value={{ onToggleTrackHidden: toggleTrack }}>
          <Timeline
            showAudioEffects={false}
            showKeyframes={false}
            onSelectElement={setPicked}
            onSeek={(time) => seekPreview(player, time)}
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
                    (operation === "lane-reorder" && index === 0)) && {
                    trackIndex: updates.track,
                  }),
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
        </TimelineEditProvider>
        {error && (
          <div className="absolute bottom-2.5 left-2.5 z-30 flex max-w-[calc(100%-1.25rem)] items-start gap-2 rounded-lg border border-danger/30 bg-panel py-1.5 pl-2.5 pr-1.5 text-ink shadow-lg sm:max-w-[min(26rem,calc(100%-12rem))]">
            <AlertCircle aria-hidden="true" className="mt-1.5 size-4 shrink-0 text-danger" />
            <p role="alert" className="max-h-20 overflow-auto py-1.5 text-xs leading-4">
              {error}
            </p>
            <ActionButton
              intent="quiet"
              aria-label="Закрыть сообщение таймлайна"
              className="size-7 min-h-7 shrink-0 px-0 text-subtle"
              onClick={() => setError("")}
            >
              <X aria-hidden="true" className="size-3.5" />
            </ActionButton>
          </div>
        )}
      </div>
    </section>
  );
}

function TimelineTools({
  selected,
  children,
}: {
  selected: TimelineElement | null;
  children: ReactNode;
}) {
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
      {children}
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
      className="grid grid-cols-2 gap-3 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const content = values.get("content");
        const initialContent = element.text?.value.replace(/[\r\n]/g, "");
        onSave({
          id: element.id,
          startTime,
          duration,
          ...(typeof content === "string" && content !== initialContent && { content }),
        });
      }}
    >
      <div className="grid min-w-0 gap-1.5 text-xs text-subtle">
        <span>Начало</span>
        <NumberField
          label="Начало, с"
          unit="с"
          min={0}
          step={0.01}
          value={startTime}
          onCommit={setStartTime}
          className="h-9 w-full rounded-md border-edge bg-canvas px-2.5 [&_input]:text-ink"
        />
      </div>
      <div className="grid min-w-0 gap-1.5 text-xs text-subtle">
        <span>Длительность</span>
        <NumberField
          label="Длительность, с"
          unit="с"
          min={0.01}
          step={0.01}
          value={duration}
          onCommit={setDuration}
          className="h-9 w-full rounded-md border-edge bg-canvas px-2.5 [&_input]:text-ink"
        />
      </div>
      {element.text !== undefined && (
        <label className="col-span-2 grid min-w-0 gap-1.5 text-xs text-subtle">
          Текст
          <Input
            name="content"
            defaultValue={element.text.value}
            className="min-h-9 w-full rounded-md border border-edge bg-canvas px-2.5 text-sm text-ink"
          />
        </label>
      )}
      <ActionButton
        type="submit"
        intent="primary"
        disabled={saving}
        className="col-span-2 mt-1 justify-self-end"
      >
        {saving ? "Сохраняем…" : "Применить"}
      </ActionButton>
    </form>
  );
}
