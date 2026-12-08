"use client";

import { RefreshCw, Save } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type BriefDocument, type BriefField, readBrief, updateBrief } from "@/shared/api/brief";
import { ActionButton } from "@/shared/ui/action-button";

export const briefLabels = { scenario: "Сценарий", design: "Дизайн", narration: "Текст диктора" };

export function BriefPanel({
  projectId,
  field,
  revision,
  visible,
}: {
  projectId: string;
  field: BriefField;
  revision: string;
  visible: boolean;
}) {
  const [document, setDocument] = useState<BriefDocument>();
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const dirtyNow = useRef(false);
  dirtyNow.current = Boolean(document && draft !== document.text);

  useEffect(() => {
    if (!visible || dirtyNow.current) return;
    let active = true;
    readBrief(projectId, field)
      .then((result) => {
        if (active && !dirtyNow.current) {
          setDocument(result);
          setDraft(result.text);
        }
      })
      .catch((failure) => {
        if (active) setError(failure.message);
      });
    return () => {
      active = false;
    };
  }, [projectId, field, revision, visible]);

  async function reload() {
    setSaving(true);
    setError("");
    try {
      const latest = await readBrief(projectId, field);
      setDocument(latest);
      setDraft(latest.text);
      setSaved(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Сбой обновления.");
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    if (!document) return;
    setSaving(true);
    setError("");
    try {
      setDocument(await updateBrief(projectId, field, { text: draft, version: document.version }));
      setSaved(true);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Сбой сохранения.");
    } finally {
      setSaving(false);
    }
  }

  const dirty = Boolean(document && draft !== document.text);
  const inputId = `brief-${field}`;
  return (
    <section
      className="space-y-4 rounded-2xl bg-panel p-5 shadow-sm"
      aria-label={briefLabels[field]}
    >
      <label className="block font-medium" htmlFor={inputId}>
        {briefLabels[field]}
      </label>
      <textarea
        id={inputId}
        spellCheck={false}
        rows={10}
        value={draft}
        disabled={!document || saving}
        onChange={(event) => {
          setDraft(event.currentTarget.value);
          setSaved(false);
        }}
        className="w-full resize-y rounded-xl border border-edge bg-canvas p-4 leading-relaxed outline-none focus-visible:outline-2 focus-visible:outline-focus"
      />
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton intent="primary" disabled={!dirty || saving} onClick={save}>
          <Save className="size-4" aria-hidden="true" />
          {saving ? "Сохраняем…" : "Сохранить"}
        </ActionButton>
        {error && (
          <ActionButton disabled={saving} onClick={reload}>
            <RefreshCw className="size-4" aria-hidden="true" />
            Загрузить сохранённый текст
          </ActionButton>
        )}
        {saved && (
          <span role="status" className="text-sm text-subtle">
            Сохранено в папке проекта
          </span>
        )}
        {error && (
          <span role="alert" className="text-sm text-danger">
            {error}
          </span>
        )}
      </div>
    </section>
  );
}
