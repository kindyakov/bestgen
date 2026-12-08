"use client";

import { Textarea } from "@ui-sdk/react/textarea";
import { RefreshCw, Save } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type BriefDocument, type BriefField, readBrief, updateBrief } from "@/shared/api/brief";
import { ActionButton } from "@/shared/ui/action-button";

export const briefLabels = { scenario: "Сценарий", design: "Дизайн", narration: "Текст диктора" };
const documents = {
  scenario: {
    file: "scenario.md",
    placeholder: "Опишите идею, ход сцен и итог ролика.",
  },
  design: {
    file: "design.md",
    placeholder: "Задайте визуальный стиль, цвета, шрифты и характер движения.",
  },
  narration: {
    file: "narration.md",
    placeholder: "Введите текст, который прочитает диктор.",
  },
};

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
  const { file, placeholder } = documents[field];
  return (
    <section
      aria-label={briefLabels[field]}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          if (dirty && !saving) void save();
        }
      }}
    >
      <Textarea
        id={inputId}
        aria-label={briefLabels[field]}
        spellCheck
        rows={field === "narration" ? 6 : 14}
        placeholder={placeholder}
        value={draft}
        disabled={!document || saving}
        onValueChange={(value) => {
          setDraft(value);
          setSaved(false);
        }}
        className="block min-h-40 max-h-[52dvh] w-full resize-y rounded-none border-0 bg-panel px-5 py-5 sm:px-8 text-base leading-7 text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
      />
      <div className="flex flex-wrap items-center gap-2 border-t border-edge bg-canvas px-5 py-3 sm:px-8">
        <span className="mr-auto text-xs text-subtle">{dirty ? "Есть изменения" : file}</span>
        <ActionButton
          title="Сохранить (Ctrl+S)"
          intent="primary"
          disabled={!dirty || saving}
          onClick={save}
        >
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
