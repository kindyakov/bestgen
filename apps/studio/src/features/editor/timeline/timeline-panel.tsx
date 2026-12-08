"use client";

import {
  NumberField,
  Timeline,
  type TimelineElement,
  usePlayerStore,
} from "@bestgen/hyperframes/timeline";
import type { HyperframesPlayer } from "@bestgen/hyperframes/player";
import { Input } from "@ui-sdk/react/input";
import { Rows3 } from "lucide-react";
import { useEffect, useState } from "react";
import type { OpenProject } from "@/shared/api/projects";
import { readTimeline, type TimelineChange, updateTimeline } from "@/shared/api/timeline";
import { ActionButton } from "@/shared/ui/action-button";

export function TimelinePanel({
  project,
  player,
  onUpdated,
}: {
  project: OpenProject;
  player: HyperframesPlayer | null;
  onUpdated: (project: OpenProject) => void;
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
          tag: clip.type === "text" ? "div" : clip.type,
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
      });
    return () => {
      active = false;
    };
  }, [project]);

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
      <h3 className="flex min-h-11 items-center gap-2 border-b border-edge px-3 text-sm font-semibold">
        <Rows3 aria-hidden="true" className="size-4 text-subtle" /> Таймлайн
      </h3>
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
