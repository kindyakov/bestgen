import { useEffect, useState } from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import type { VariantVoice } from "./use-variant-voice";

const path = "/narration/settings";
const checkPath = `${path}/check`;
type Settings = paths[typeof path]["get"]["responses"][200]["content"]["application/json"];
type CheckedVoice =
  paths[typeof checkPath]["post"]["responses"][200]["content"]["application/json"];
type Provider = Settings["provider"];

export type VariantEditor = {
  effective: VariantVoice["effective"];
  disabled: boolean;
  setDirty: (dirty: boolean) => void;
  save: (change: {
    mode: "custom";
    settings: { provider: Provider; model: string; voice: string; instructions?: string };
  }) => Promise<boolean>;
};

export function useVoiceSettings(variant?: VariantEditor) {
  const [settings, setSettings] = useState<Settings>();
  const [provider, setProvider] = useState<Provider | undefined>(variant?.effective.provider);
  const [model, setModel] = useState<string | undefined>(variant?.effective.model);
  const [voice, setVoice] = useState<string | undefined>(variant?.effective.voice);
  const [instructions, setInstructions] = useState<string | undefined>(
    variant ? (variant.effective.instructions ?? "") : undefined,
  );
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<CheckedVoice>();
  const [saved, setSaved] = useState<"settings" | "key" | "removed">();
  const [removing, setRemoving] = useState(false);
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
    return {
      status: "loading" as const,
      error,
      retry() {
        setError("");
        setAttempt((value) => value + 1);
      },
    };
  const providers = (Object.keys(settings.providers) as Provider[]).map((value) => ({
    value,
    label: settings.providers[value].label,
  }));
  const selectedProvider = provider ?? settings.provider;
  const configured = settings.providers[selectedProvider];
  const gemini = selectedProvider === "gemini";
  const selectedInstructions = instructions ?? configured.instructions ?? "";
  const selectedModel = model ?? configured.model;
  const selectedVoice = voice ?? configured.voice;
  const modelId = selectedModel.trim();
  const current = configured.models.find(({ id }) => id === (modelId || configured.defaultModel));

  const supportsInstructions = current?.capabilities.instructions ?? gemini;

  const busy = variant?.disabled || saving || refreshing || Boolean(checking);

  async function refreshCatalog() {
    if (busy) return;
    setRefreshing(true);
    setError("");
    try {
      const updated = await apiRequest<Settings>(`${path}/catalog`, "POST", {
        provider: selectedProvider,
      });
      setSettings(updated);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось обновить каталог.");
    } finally {
      setRefreshing(false);
    }
  }

  function changeModel(value: string) {
    setModel(value);
    changeVoice("");
  }

  const newKey = apiKey.trim();
  const hasKey = Boolean(newKey || configured.hasKey);
  const voiceValues = {
    provider: selectedProvider,
    model: selectedModel,
    voice: selectedVoice,
    instructions: supportsInstructions ? selectedInstructions : undefined,
  };
  const formValues = { ...voiceValues, apiKey: newKey || undefined };

  async function save(removeKey = false) {
    if (busy) return;
    setSaving(true);
    setSaved(undefined);
    setError("");
    try {
      if (variant) {
        if (await variant.save({ mode: "custom", settings: voiceValues })) setSaved("settings");
        return;
      }
      const updated = await apiRequest<Settings>(path, "PUT", {
        ...formValues,
        removeKey: removeKey || undefined,
      });
      setSettings(updated);
      setProvider(undefined);
      setModel(undefined);
      setVoice(undefined);
      setInstructions(undefined);
      setApiKey("");
      setRemoving(false);
      if (removeKey) setChecked(undefined);
      setSaved(removeKey ? "removed" : newKey ? "key" : "settings");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось сохранить настройки.");
    } finally {
      setSaving(false);
    }
  }

  async function check() {
    if (busy) return;
    setChecking(true);
    setChecked(undefined);
    setError("");
    try {
      setChecked(
        await apiRequest<CheckedVoice>(checkPath, "POST", {
          ...formValues,
        }),
      );
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Сбой проверки озвучки.");
    } finally {
      setChecking(false);
    }
  }

  function changed() {
    setError("");
    variant?.setDirty(true);
    setSaved(undefined);
    setChecked(undefined);
  }
  function changeVoice(value: string) {
    changed();
    setVoice(value);
  }
  function changeProvider(value: Provider) {
    changed();
    setProvider(value);
    setRemoving(false);
    setModel(undefined);
    setVoice(undefined);
    setInstructions(undefined);
    setApiKey("");
  }
  function changeKey(value: string) {
    setError("");
    setApiKey(value);
    setRemoving(false);
    setSaved(undefined);
    setChecked(undefined);
  }
  function changeInstructions(value: string) {
    changed();
    setInstructions(value);
  }

  return {
    status: "ready" as const,
    error,
    providers,
    selectedProvider,
    gemini,
    busy,
    saving,
    saved,
    checking,
    checked,
    removing,
    hasKey,
    save,
    check,
    changeProvider,
    keyField: { apiKey, configured, gemini, removing, setRemoving, changeKey, save },
    catalog: {
      configured,
      current,
      formValues,
      supportsInstructions,
      selectedInstructions,
      changeModel,
      changeVoice,
      changeInstructions,
      refreshCatalog,
      refreshing,
    },
  };
}
export type VoiceSettings = ReturnType<typeof useVoiceSettings>;
