"use client";

import { type TabsController, Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { Textarea } from "@ui-sdk/react/textarea";
import { Eye, Pencil, RefreshCw, Save } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Components } from "streamdown";
import { type BriefDocument, type BriefField, readBrief, updateBrief } from "@/shared/api/brief";
import { PauseControl } from "@/features/narration/pause-control";
import { ActionButton } from "@/shared/ui/action-button";

export const briefLabels = { scenario: "Сценарий", design: "Дизайн", narration: "Текст диктора" };
const Markdown = dynamic(() => import("streamdown").then(({ Streamdown }) => Streamdown), {
  ssr: false,
  loading: () => (
    <p role="status" className="text-sm text-subtle">
      Готовим просмотр…
    </p>
  ),
});
const markdownComponents: Components = {
  img: ({ src, alt }) =>
    typeof src === "string" && /^https?:\/\//i.test(src) ? (
      <a href={src} target="_blank" rel="noreferrer" className="text-focus underline">
        {alt || "Открыть изображение"}
      </a>
    ) : (
      <span className="text-subtle">{alt || "Изображение"}</span>
    ),
};

const tabClass =
  "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md border border-transparent px-2.5 text-xs font-semibold whitespace-nowrap text-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-focus data-selected:border-edge data-selected:bg-raised data-selected:text-ink";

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
  fragments,
  onDirty,
  controller,
  projectId,
  field,
  revision,
  visible,
}: {
  fragments?: ReactNode;
  onDirty?: (dirty: boolean) => void;
  controller?: TabsController;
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
  const editor = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const dirtyNow = useRef(false);
  const dirty = Boolean(document && draft !== document.text);
  dirtyNow.current = dirty;
  useEffect(() => onDirty?.(dirty), [dirty, onDirty]);

  useEffect(() => {
    if (!visible || dirtyNow.current) return;
    let active = true;
    readBrief(projectId, field)
      .then((result) => {
        if (active && !dirtyNow.current) {
          setDocument(result);
          setDraft(result.text);
          setError("");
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

  function changeDraft(value: string) {
    setDraft(value);
    setSaved(false);
  }
  if (!visible) return null;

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
      <Tabs controller={controller} defaultValue="preview">
        <div className="border-b border-edge bg-panel px-5 py-2.5 sm:px-8">
          <TabsList
            aria-label="Режим документа"
            className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-edge bg-canvas p-0.5"
          >
            <TabsTab value="preview" className={tabClass}>
              <Eye aria-hidden="true" className="size-3.5" /> Просмотр
            </TabsTab>
            <TabsTab value="edit" className={tabClass}>
              <Pencil aria-hidden="true" className="size-3.5" />{" "}
              {fragments ? "Текст" : "Редактирование"}
            </TabsTab>
            {fragments && (
              <TabsTab value="fragments" className={tabClass}>
                Фрагменты
              </TabsTab>
            )}
          </TabsList>
        </div>
        <TabsPanel
          value="preview"
          className="bestgen-chat wd-root min-h-40 bg-panel px-5 py-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus sm:px-8"
        >
          <div ref={previewRef} className="mx-auto w-full max-w-3xl">
            {draft.trim() ? (
              <Markdown
                mode="static"
                shikiTheme={["github-light", "github-dark"]}
                components={markdownComponents}
                tableMaxHeight={0}
                codeBlockMaxHeight={0}
                portal={() =>
                  previewRef.current?.closest<HTMLElement>("[data-studio-overlay]") ?? null
                }
                className={`[&>*:first-child]:mt-0 [&>*:last-child]:mb-0 ${field === "narration" ? "[&_p]:whitespace-pre-line" : ""}`}
              >
                {draft}
              </Markdown>
            ) : document ? (
              <p className="text-sm text-subtle">Документ пока пуст.</p>
            ) : !error ? (
              <p role="status" className="text-sm text-subtle">
                Загружаем документ…
              </p>
            ) : null}
          </div>
        </TabsPanel>
        <TabsPanel
          value="edit"
          className="focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          <Textarea
            ref={editor}
            aria-label={briefLabels[field]}
            spellCheck
            rows={field === "narration" ? 6 : 14}
            placeholder={placeholder}
            value={draft}
            disabled={!document || saving}
            onValueChange={changeDraft}
            className="block min-h-40 max-h-[52dvh] w-full resize-y rounded-none border-0 bg-panel px-5 py-5 font-mono text-sm leading-6 text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus sm:px-8"
          />
          {field === "narration" && (
            <PauseControl editor={editor} disabled={!document || saving} onChange={changeDraft} />
          )}
        </TabsPanel>
        {fragments && (
          <TabsPanel
            value="fragments"
            className="max-h-[52dvh] p-0 overflow-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          >
            {fragments}
          </TabsPanel>
        )}
      </Tabs>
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
