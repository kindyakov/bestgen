import { Input } from "@ui-sdk/react/input";
import { BookOpen, ChevronDown, X } from "lucide-react";
import { useId, useState, useRef } from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";

type Dictionary =
  paths["/narration/settings/pronunciation"]["get"]["responses"][200]["content"]["application/json"];
type Row = Dictionary["entries"][number] & { id: number };

export function Pronunciation({
  path,
  disabled,
  onDirty,
}: {
  path?: string;
  disabled?: boolean;
  onDirty?: (dirty: boolean) => void;
}) {
  const id = useId();
  const nextId = useRef(0);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const busy = disabled || pending;
  function update(next: Row[]) {
    setRows(next);
    setSaved(false);
    setError("");
    setDirty(true);
    onDirty?.(true);
  }
  async function sync(save = false) {
    setError("");
    setPending(true);
    setSaved(false);
    try {
      const body = save
        ? {
            entries: rows?.map(({ word, pronunciation }) => ({
              word: word.trim(),
              pronunciation: pronunciation.trim(),
            })),
          }
        : undefined;
      const dictionary = await apiRequest<Dictionary>(
        (path ?? "/narration") + "/settings/pronunciation",
        save ? "PUT" : "GET",
        body,
      );
      setRows(dictionary.entries.map((entry) => ({ ...entry, id: nextId.current++ })));
      setSaved(save);
      setDirty(false);
      onDirty?.(false);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось обновить словарь.");
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="border-t border-edge text-sm">
      <ActionButton
        aria-expanded={open}
        aria-controls={id}
        disabled={busy}
        intent="quiet"
        className="group w-full px-4 min-h-11"
        onClick={() => {
          setOpen(!open);
          if (!open && !dirty) void sync();
        }}
      >
        <BookOpen className="size-4 text-subtle" aria-hidden="true" /> Словарь произношения
        <ChevronDown
          className="ml-auto size-4 text-subtle group-aria-expanded:rotate-180"
          aria-hidden="true"
        />
      </ActionButton>
      {dirty && !open && (
        <p className="px-4 pb-3 text-subtle">Сохраните изменения словаря или отмените их.</p>
      )}
      <div id={id} hidden={!open}>
        <div className="grid gap-3 px-4 pb-4">
          <p className="text-subtle">
            {path
              ? "Правила варианта имеют приоритет над общим словарём студии."
              : "Общий словарь действует во всех проектах."}{" "}
            Текст диктора останется прежним.
          </p>
          {rows?.map((row, i) => (
            <div key={row.id} className="flex items-end gap-2">
              {(["word", "pronunciation"] as const).map((field) => {
                const label = field === "word" ? "Написание" : "Произношение";
                return (
                  <label key={field} className="grid min-w-0 flex-1 gap-1 text-xs text-subtle">
                    {label}
                    <Input
                      aria-label={label + " " + (i + 1)}
                      disabled={busy}
                      className="min-h-9 w-full rounded-md border border-edge bg-canvas px-2 text-sm text-ink"
                      placeholder={field === "word" ? "Kubernetes" : "Кубернетес"}
                      value={row[field]}
                      onValueChange={(value) =>
                        update(
                          rows.map((item) => (item === row ? { ...row, [field]: value } : item)),
                        )
                      }
                    />
                  </label>
                );
              })}
              <ActionButton
                aria-label={"Удалить слово " + (i + 1)}
                intent="quiet"
                disabled={busy}
                onClick={() => update(rows.filter((item) => item !== row))}
              >
                <X className="size-4" aria-hidden="true" />
              </ActionButton>
            </div>
          ))}
          {rows && (
            <div className="flex flex-wrap gap-2">
              <ActionButton
                disabled={busy}
                onClick={() =>
                  update([...rows, { id: nextId.current++, word: "", pronunciation: "" }])
                }
              >
                Добавить слово
              </ActionButton>
              <ActionButton
                disabled={
                  busy ||
                  !dirty ||
                  rows.some((item) => !item.word.trim() || !item.pronunciation.trim())
                }
                onClick={() => sync(true)}
              >
                Сохранить словарь
              </ActionButton>
              {dirty && (
                <ActionButton disabled={busy} intent="quiet" onClick={() => sync()}>
                  Отменить правки
                </ActionButton>
              )}
            </div>
          )}
          {pending && <p role="status">Обновляем словарь…</p>}
          {error && (
            <p className="text-danger" role="alert">
              {error}
            </p>
          )}
          {saved && (
            <p className="text-success" role="status">
              Словарь сохранён.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
