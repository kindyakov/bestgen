"use client";

import { Timeline, type TimelineElement, usePlayerStore } from "@bestgen/hyperframes/timeline";
import type { HyperframesPlayer } from "@bestgen/hyperframes/player";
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
        const clips: TimelineElement[] = elements.map((clip) => ({
          id: clip.id,
          label: clip.name,
          tag: clip.type === "text" ? "div" : clip.type,
          start: clip.startTime,
          duration: clip.duration,
          track: clip.type === "audio" ? 2 : clip.type === "text" ? 1 : 0,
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

  async function save(change: TimelineChange) {
    setSaving(true);
    setError("");
    try {
      onUpdated(await updateTimeline(project, change));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Сбой сохранения монтажа.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl bg-panel p-4" aria-label="Таймлайн">
      <h3 className="font-semibold">Таймлайн</h3>
      <div className="h-48 overflow-hidden rounded-xl border border-edge">
        <Timeline
          showAudioEffects={false}
          showKeyframes={false}
          onSelectElement={setPicked}
          onSeek={(time) => player?.seek(time)}
          onMoveElement={(element, updates) =>
            save({ id: element.id, startTime: updates.start, duration: element.duration })
          }
          onResizeElement={(element, updates) =>
            save({ id: element.id, startTime: updates.start, duration: updates.duration })
          }
          theme={{
            shellBackground: "var(--bestgen-panel)",
            rowBackground: "var(--bestgen-canvas)",
            gutterBackground: "var(--bestgen-panel)",
            textPrimary: "var(--bestgen-ink)",
            textSecondary: "var(--bestgen-subtle)",
            clipBackground: "var(--bestgen-control-hover)",
            clipBackgroundActive: "var(--bestgen-action-hover)",
            handleColor: "var(--bestgen-focus)",
          }}
        />
      </div>
      {picked && (
        <Inspector
          key={`${project.revision}/${picked.id}`}
          element={picked}
          saving={saving}
          onSave={save}
        />
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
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
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const content = values.get("content");
        onSave({
          id: element.id,
          startTime: Number(values.get("start")),
          duration: Number(values.get("duration")),
          ...(typeof content === "string" && { content }),
        });
      }}
    >
      <label className="grid gap-1 text-sm">
        Начало, с
        <input
          name="start"
          type="number"
          min="0"
          step="0.01"
          required
          defaultValue={element.start}
          className="w-24 rounded-md border border-edge bg-canvas p-2"
        />
      </label>
      <label className="grid gap-1 text-sm">
        Длительность, с
        <input
          name="duration"
          type="number"
          min="0.01"
          step="0.01"
          required
          defaultValue={element.duration}
          className="w-24 rounded-md border border-edge bg-canvas p-2"
        />
      </label>
      {element.text !== undefined && (
        <label className="grid min-w-32 flex-1 gap-1 text-sm">
          Текст
          <input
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
