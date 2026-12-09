"use client";

import { Input } from "@ui-sdk/react/input";
import { useEffect, useState, type FormEvent } from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";
import { StudioSelect } from "@/shared/ui/studio-select";

const path = "/narration/settings";
type Settings = paths[typeof path]["get"]["responses"][200]["content"]["application/json"];
type Provider = Settings["provider"];

const providers = [
  { value: "routerai", label: "RouterAI" },
  { value: "polza", label: "PolzaAI" },
] as const;
const fieldClass = "min-h-9 w-full rounded-md border border-edge bg-canvas px-2.5 text-sm text-ink";

export function NarrationSettings() {
  const [settings, setSettings] = useState<Settings>();
  const [provider, setProvider] = useState<Provider>();
  const [model, setModel] = useState<string>();
  const [voice, setVoice] = useState<string>();
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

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
  const credentialsLabel = configured.hasKey ? "Ключ подключён" : "Введите ключ провайдера";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      const updated = await apiRequest<Settings>(path, "PUT", {
        provider: selectedProvider,
        model: selectedModel,
        voice: selectedVoice,
        apiKey: apiKey.trim() || undefined,
      });
      setSettings(updated);
      setProvider(undefined);
      setModel(undefined);
      setVoice(undefined);
      setApiKey("");
      setSaved(true);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось сохранить настройки.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="rounded-xl border border-edge bg-canvas/40 p-4">
      <fieldset disabled={saving} className="grid min-w-0 gap-4">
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
              setSaved(false);
              setError("");
            }}
          />
        </div>
        <label className="grid gap-1 text-xs text-subtle">
          API-ключ
          <Input
            className={fieldClass}
            type="password"
            autoComplete="off"
            data-agent-secret
            maxLength={2048}
            value={apiKey}
            placeholder={credentialsLabel}
            onValueChange={(value) => {
              setApiKey(value);
              setSaved(false);
            }}
          />
        </label>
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
              setSaved(false);
            }}
          />
        </label>
        <label className="grid gap-1 text-xs text-subtle">
          Голос
          <Input
            className={fieldClass}
            value={selectedVoice}
            maxLength={200}
            placeholder="По умолчанию"
            onValueChange={(value) => {
              setVoice(value);
              setSaved(false);
            }}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3 border-t border-edge pt-4">
          <ActionButton intent="primary" type="submit" disabled={saving}>
            {saving ? "Сохраняем…" : "Сохранить настройки"}
          </ActionButton>
          {saved && (
            <p role="status" className="text-sm text-success">
              Настройки сохранены.
            </p>
          )}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
