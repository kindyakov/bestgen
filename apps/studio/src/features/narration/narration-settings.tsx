"use client";

import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteLabel,
  AutocompleteList,
  AutocompleteTrigger,
} from "@ui-sdk/react/autocomplete";
import { Input } from "@ui-sdk/react/input";
import { ChevronDown, Volume2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";
import { StudioSelect } from "@/shared/ui/studio-select";
import { voiceSuggestions } from "./voice-suggestions";

const path = "/narration/settings";
const checkPath = `${path}/check`;
type Settings = paths[typeof path]["get"]["responses"][200]["content"]["application/json"];
type CheckedVoice =
  paths[typeof checkPath]["post"]["responses"][200]["content"]["application/json"];
type Provider = Settings["provider"];

const providers = [
  { value: "routerai", label: "RouterAI" },
  { value: "polza", label: "PolzaAI" },
] as const;
const fieldClass = "min-h-9 w-full rounded-md border border-edge bg-canvas px-2.5 text-sm text-ink";

export function NarrationSettings() {
  const keyStatusId = useId();
  const samplePlayer = useRef<HTMLAudioElement>(null);
  const [settings, setSettings] = useState<Settings>();
  const [provider, setProvider] = useState<Provider>();
  const [model, setModel] = useState<string>();
  const [voice, setVoice] = useState<string>();
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState<"check" | "listen">();
  const [checked, setChecked] = useState<CheckedVoice>();
  const [saved, setSaved] = useState<"settings" | "key">();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const sample = checked?.audioBase64;

  useEffect(() => {
    let active = true;
    void apiRequest<Settings>(path).then(
      (value) => {
        if (active) setSettings(value);
      },
      (error: Error) => {
        if (active) setError(error.message);
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (!sample) return;
    const player = samplePlayer.current;
    return () => player?.pause();
  }, [sample]);

  if (!settings)
    return error ? (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
        <ActionButton
          onClick={() => {
            setError("");
            setAttempt((value) => value + 1);
          }}
        >
          Повторить
        </ActionButton>
      </div>
    ) : (
      <p role="status" className="text-sm text-subtle">
        Загружаем настройки озвучки…
      </p>
    );

  const selectedProvider = provider ?? settings.provider;
  const configured = settings.providers[selectedProvider];
  const selectedModel = model ?? configured.model;
  const selectedVoice = voice ?? configured.voice;
  const modelId = selectedModel.trim();
  const voiceOptions = voiceSuggestions(selectedProvider, modelId);
  const modelPage =
    selectedProvider === "routerai" && /^[\w.-]+\/[\w.-]+$/.test(modelId)
      ? `https://routerai.ru/models/${modelId}`
      : undefined;
  const newKey = apiKey.trim();
  const hasKey = Boolean(newKey || configured.hasKey);
  const formValues = {
    provider: selectedProvider,
    model: selectedModel,
    voice: selectedVoice,
    apiKey: newKey || undefined,
  };
  const keyStatus = newKey
    ? "Новый ключ ещё не сохранён"
    : configured.hasKey
      ? "API-ключ настроен"
      : "API-ключ не задан";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || checking) return;
    setSaving(true);
    setSaved(undefined);
    setError("");
    try {
      const updated = await apiRequest<Settings>(path, "PUT", formValues);
      setSettings(updated);
      setProvider(undefined);
      setModel(undefined);
      setVoice(undefined);
      setApiKey("");
      setSaved(newKey ? "key" : "settings");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось сохранить настройки.");
    } finally {
      setSaving(false);
    }
  }

  async function check(mode: "check" | "listen") {
    if (checking || saving) return;
    setChecking(mode);
    setChecked(undefined);
    setError("");
    try {
      setChecked(
        await apiRequest<CheckedVoice>(checkPath, "POST", {
          ...formValues,
          includeAudio: mode === "listen" || undefined,
        }),
      );
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Сбой проверки озвучки.");
    } finally {
      setChecking(undefined);
    }
  }

  function changeVoice(value: string) {
    setVoice(value);
    setSaved(undefined);
    setChecked(undefined);
  }

  return (
    <form onSubmit={save} className="rounded-xl border border-edge bg-canvas/40 p-4">
      <fieldset disabled={saving || Boolean(checking)} className="grid min-w-0 gap-4">
        <legend className="mb-4 text-base font-semibold">Озвучка</legend>
        <div className="grid gap-1 text-xs text-subtle">
          <span>Провайдер</span>
          <StudioSelect
            label="Провайдер озвучки"
            className="w-full"
            value={selectedProvider}
            options={providers}
            onChange={(value) => {
              setProvider(value);
              setModel(undefined);
              setVoice(undefined);
              setApiKey("");
              setSaved(undefined);
              setChecked(undefined);
              setError("");
            }}
          />
        </div>
        <div className="grid gap-1.5">
          <label className="grid gap-1 text-xs text-subtle">
            API-ключ
            <Input
              aria-describedby={keyStatusId}
              className={fieldClass}
              type="password"
              autoComplete="off"
              data-agent-secret
              maxLength={2048}
              value={apiKey}
              placeholder={
                configured.hasKey ? "Введите новый ключ для замены" : "Введите ключ провайдера"
              }
              onValueChange={(value) => {
                setApiKey(value);
                setSaved(undefined);
                setChecked(undefined);
              }}
            />
          </label>
          <p
            id={keyStatusId}
            role="status"
            className={`flex items-center gap-1.5 text-xs font-medium ${configured.hasKey && !newKey ? "text-success" : "text-subtle"}`}
          >
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
            {keyStatus}
          </p>
        </div>
        <label className="grid gap-1 text-xs text-subtle">
          Модель озвучки
          <Input
            className={fieldClass}
            value={selectedModel}
            maxLength={200}
            placeholder="По умолчанию"
            onValueChange={(value) => {
              setModel(value);
              setVoice("");
              setSaved(undefined);
              setChecked(undefined);
            }}
          />
        </label>
        <div className="grid gap-1.5 text-xs text-subtle">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
            {voiceOptions ? (
              <Autocomplete
                key={selectedProvider + "/" + modelId}
                value={selectedVoice}
                onValueChange={changeVoice}
                filter={(item, query) =>
                  voiceOptions.includes(query) ||
                  item.value.toLowerCase().includes(query.toLowerCase())
                }
              >
                <div className="grid gap-1">
                  <AutocompleteLabel>Голос</AutocompleteLabel>
                  <div className="relative min-w-0">
                    <AutocompleteInput
                      className={`${fieldClass} pr-9`}
                      placeholder="Выберите или введите голос"
                      maxLength={200}
                    />
                    <AutocompleteTrigger
                      aria-label="Показать подсказки голосов"
                      className="absolute inset-y-0 right-0 grid w-9 cursor-pointer place-items-center rounded-r-md text-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
                    >
                      <ChevronDown aria-hidden="true" className="size-3.5" />
                    </AutocompleteTrigger>
                  </div>
                </div>
                <AutocompleteContent className="z-50 w-(--anchor-width) max-w-(--available-width) rounded-lg border border-edge bg-panel p-1 text-ink shadow-xl">
                  <AutocompleteEmpty className="px-2.5 py-2 text-sm text-subtle">
                    Этот голос можно ввести вручную.
                  </AutocompleteEmpty>
                  <AutocompleteList className="max-h-52 overflow-y-auto overscroll-contain">
                    {voiceOptions.map((option) => (
                      <AutocompleteItem
                        key={option}
                        value={option}
                        className="cursor-pointer rounded-md px-2.5 py-1.5 text-sm wrap-anywhere data-highlighted:bg-control-hover"
                      >
                        {option}
                      </AutocompleteItem>
                    ))}
                  </AutocompleteList>
                </AutocompleteContent>
              </Autocomplete>
            ) : (
              <label className="grid gap-1">
                Голос
                <Input
                  className={fieldClass}
                  value={selectedVoice}
                  maxLength={200}
                  placeholder="Идентификатор голоса"
                  onValueChange={changeVoice}
                />
              </label>
            )}
            <ActionButton
              aria-label="Послушать выбранный голос"
              disabled={!hasKey || Boolean(checking)}
              onClick={() => check("listen")}
              className="gap-1.5 px-2.5 text-xs"
            >
              <Volume2 className="size-4 shrink-0" aria-hidden="true" />
              <span>{checking === "listen" ? "Готовим…" : "Послушать"}</span>
            </ActionButton>
          </div>
          {sample && (
            <audio
              ref={samplePlayer}
              aria-label="Пример выбранного голоса"
              className="mt-1 w-full"
              src={`data:${checked?.audioMime ?? "audio/mpeg"};base64,${sample}`}
              controls
              autoPlay
            />
          )}
          {modelPage && (
            <a
              className="w-fit text-focus underline"
              href={modelPage}
              target="_blank"
              rel="noreferrer"
            >
              Голоса на странице модели RouterAI
            </a>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-edge pt-4">
          <ActionButton intent="primary" type="submit" disabled={saving}>
            {saving ? "Сохраняем…" : "Сохранить настройки"}
          </ActionButton>
          <ActionButton onClick={() => check("check")} disabled={Boolean(checking) || !hasKey}>
            {checking === "check" ? "Проверяем озвучку…" : "Проверить ключ"}
          </ActionButton>
          {saved && (
            <p role="status" className="text-sm text-success">
              {saved === "key" ? "API-ключ и настройки сохранены." : "Настройки сохранены."}
            </p>
          )}
        </div>
        {checked && !sample && (
          <p role="status" className="wrap-anywhere text-sm text-success">
            Озвучка работает. Тестовая фраза создана голосом {checked.voice} на модели{" "}
            {checked.model}.
          </p>
        )}
      </fieldset>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
