import { Textarea } from "@ui-sdk/react/textarea";
import { useEffect, useRef, useState } from "react";
import { type CanvasTarget, updateCanvas } from "@/shared/api/canvas";
import type { OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";

export function CanvasTextEditor({
  target,
  text,
  conflict,
  project,
  onClose,
  onUpdated,
}: {
  target: CanvasTarget;
  text: string;
  conflict: boolean;
  project: OpenProject;
  onClose: () => void;
  onUpdated: (project: OpenProject) => void;
}) {
  const [value, setValue] = useState(text);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  async function save() {
    if (inFlight.current || conflict || value === text) return;
    inFlight.current = true;
    setSaving(true);
    setError("");
    try {
      const updated = await updateCanvas(project, target, { text: value });
      onClose();
      onUpdated(updated);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось сохранить текст.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <form
      aria-label="Правка текста в кадре"
      className="z-10 col-start-1 row-start-1 grid w-full max-w-sm gap-2 rounded-lg border border-edge bg-panel p-3 text-ink shadow-2xl"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing && !inFlight.current) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <label className="grid gap-1 text-xs font-medium">
        Текст в кадре
        <Textarea
          ref={input}
          value={value}
          onValueChange={setValue}
          maxLength={8000}
          rows={2}
          submitShortcut="mod+enter"
          readOnly={saving}
          className="w-full rounded-md border border-edge bg-canvas px-2 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-focus"
        />
      </label>
      {conflict && !saving && (
        <p role="alert" className="text-xs text-danger">
          Проект изменился. Скопируйте свой текст и нажмите «Отмена», чтобы открыть новую версию.
        </p>
      )}
      {error && !conflict && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <ActionButton intent="quiet" disabled={saving} onClick={onClose}>
          Отмена
        </ActionButton>
        <ActionButton
          type="submit"
          intent="primary"
          disabled={saving || conflict || value === text}
        >
          {saving ? "Сохраняем…" : "Сохранить текст"}
        </ActionButton>
      </div>
    </form>
  );
}
