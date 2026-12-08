"use client";

import { Input } from "@ui-sdk/react/input";
import { Textarea } from "@ui-sdk/react/textarea";
import { X } from "lucide-react";
import { useState } from "react";
import type { OpenProject } from "@/shared/api/projects";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";

type Patch = paths["/projects/{id}/canvas"]["patch"]["requestBody"]["content"]["application/json"];

export function CanvasProperties({
  selection,
  project,
  onUpdated,
  onClose,
}: {
  selection: {
    id: string | null;
    selector: string;
    label: string;
    textContent: string | null;
    dataAttributes: Record<string, string>;
  };
  project: OpenProject;
  onUpdated: (project: OpenProject) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(selection.textContent ?? "");
  const [color, setColor] = useState("");
  const [size, setSize] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = selection.id || undefined;
  const hfId =
    selection.dataAttributes["data-hf-id"] ??
    selection.dataAttributes["hf-id"] ??
    /\[data-hf-id=["']([^"']+)["']\]/.exec(selection.selector)?.[1];
  const canEditText = Boolean(selection.textContent?.trim());
  const dirty = (canEditText && text !== selection.textContent) || Boolean(color || size);
  async function save() {
    setBusy(true);
    setError("");
    try {
      const patch: Patch = {
        revision: project.revision,
        target: { id, hfId },
        change: {
          ...(canEditText && text !== selection.textContent && { text }),
          ...(color && { color }),
          ...(size && { fontSize: Number(size) }),
        },
      };
      onUpdated(
        await apiRequest<OpenProject>(`/projects/${project.projectId}/canvas`, "PATCH", patch),
      );
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось сохранить кадр.");
    } finally {
      setBusy(false);
    }
  }
  const field = "w-full rounded-md border border-edge bg-canvas px-2 py-1.5 text-sm text-ink";
  return (
    <form
      aria-label="Свойства элемента кадра"
      className="max-h-[35svh] shrink-0 overflow-auto border-t border-edge bg-panel px-3 py-2"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <header className="flex items-center justify-between gap-2">
        <h3 className="min-w-0 truncate text-sm font-semibold">
          Элемент <span className="font-mono text-xs text-subtle">{selection.label}</span>
        </h3>
        <ActionButton
          intent="quiet"
          className="size-8 min-h-8 px-0"
          onClick={onClose}
          aria-label="Снять выделение"
        >
          <X aria-hidden className="size-4" />
        </ActionButton>
      </header>
      {id || hfId ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {canEditText && (
            <label className="grid gap-1 text-xs text-subtle sm:col-span-2">
              Текст
              <Textarea
                className={field}
                value={text}
                onValueChange={setText}
                rows={2}
                maxLength={8000}
              />
            </label>
          )}
          <label className="grid gap-1 text-xs text-subtle">
            Цвет текста
            <Input
              className={field}
              value={color}
              onValueChange={setColor}
              placeholder="#ffffff"
              pattern="#[0-9a-fA-F]{6}"
            />
          </label>
          <label className="grid gap-1 text-xs text-subtle">
            Размер шрифта, px
            <Input
              className={field}
              type="number"
              min={1}
              max={500}
              value={size}
              onValueChange={setSize}
            />
          </label>
          {error && (
            <p className="text-xs text-danger sm:col-span-2" role="alert">
              {error}
            </p>
          )}
          <ActionButton
            intent="primary"
            className="justify-self-start"
            type="submit"
            disabled={!dirty || busy}
          >
            {busy ? "Сохраняем…" : "Сохранить правку"}
          </ActionButton>
        </div>
      ) : (
        <p className="text-xs text-subtle">У элемента нет идентификатора в исходном HTML.</p>
      )}
    </form>
  );
}
