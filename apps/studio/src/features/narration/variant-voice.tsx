import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion";
import { ChevronDown, Mic } from "lucide-react";
import { useEffect, useState } from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";
import { NarrationSettings } from "./narration-settings";

type Endpoint = paths["/projects/{id}/narration/settings"];
export type VariantVoice = Endpoint["get"]["responses"][200]["content"]["application/json"];
type Change = Endpoint["put"]["requestBody"]["content"]["application/json"];

export function useVariantVoice(path: string, visible: boolean, revision: string) {
  const [voice, setVoice] = useState<VariantVoice>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [dirty, setDirty] = useState(false);
  const url = path + "/settings";
  useEffect(() => {
    if (!visible) {
      setVoice(undefined);
      setDirty(false);
      return;
    }
    let active = true;
    setError("");
    void apiRequest<VariantVoice>(url).then(
      (result) => {
        if (active) setVoice(result);
      },
      (problem: Error) => {
        if (active) setError(problem.message);
      },
    );
    return () => {
      active = false;
    };
  }, [url, visible, revision, attempt]);

  async function save(change: Change) {
    setSaving(true);
    setError("");
    try {
      setVoice(await apiRequest<VariantVoice>(url, "PUT", change));
      setDirty(false);
      return true;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось сохранить голос.");
      return false;
    } finally {
      setSaving(false);
    }
  }
  return { voice, saving, dirty, setDirty, error, save, retry: () => setAttempt((n) => n + 1) };
}

export function VariantVoicePanel({
  state,
  disabled,
}: {
  state: ReturnType<typeof useVariantVoice>;
  disabled: boolean;
}) {
  const { voice, saving, dirty, setDirty, error, save, retry } = state;
  const { effective, mode, recording } = voice ?? {};
  return (
    <div className="border-b border-edge text-sm">
      {effective && (
        <Accordion className="block w-full max-w-none">
          <AccordionItem value="voice">
            <AccordionHeader>
              <AccordionTrigger className="group flex min-h-11 w-full cursor-pointer items-center gap-2 px-4 py-2 text-left font-semibold hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus">
                <Mic aria-hidden="true" className="size-4 shrink-0 text-subtle" />
                <span>Голос диктора</span>
                <span className="min-w-0 flex-1 truncate text-xs font-normal text-subtle">
                  {mode === "inherit" ? "Студия" : "Вариант"} · {effective.voice} ·{" "}
                  {effective.model}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 shrink-0 group-aria-expanded:rotate-180"
                />
              </AccordionTrigger>
            </AccordionHeader>
            <AccordionPanel keepMounted className="grid gap-3 px-4 pb-4">
              <p className="wrap-anywhere">
                {effective.provider} · {effective.model} · {effective.voice}
                {effective.instructions && " · " + effective.instructions}
              </p>
              {!effective.hasKey && (
                <p className="text-subtle">Добавьте API-ключ в настройках студии для синтеза.</p>
              )}
              <ActionButton
                disabled={disabled || saving}
                className="justify-self-start"
                onClick={() => save({ mode: mode === "inherit" ? "custom" : "inherit" })}
              >
                {mode === "inherit" ? "Настроить для варианта" : "Вернуть настройки студии"}
              </ActionButton>
              {mode === "custom" && (
                <NarrationSettings
                  variant={{ effective, disabled: disabled || saving, setDirty, save }}
                />
              )}
            </AccordionPanel>
          </AccordionItem>
        </Accordion>
      )}
      {dirty && (
        <p role="status" className="px-4 pb-3 text-xs">
          Сохраните настройки варианта перед синтезом.
        </p>
      )}
      {recording && (
        <div className="grid gap-1 px-4 pb-3 text-xs wrap-anywhere">
          <p>
            Запись · {recording.voice ?? "Голос неизвестен"} · {recording.duration.toFixed(2)} с
          </p>
          {recording.settingsChanged && (
            <p role="status" className="font-medium">
              Настройки изменились. Новый голос · {effective?.voice}. Запись сохранена до
              переозвучки.
            </p>
          )}
        </div>
      )}
      {error && (
        <div className="p-4">
          <p role="alert" className="text-danger">
            {error}
          </p>
          {!voice && <ActionButton onClick={retry}>Повторить загрузку настроек</ActionButton>}
        </div>
      )}
    </div>
  );
}
