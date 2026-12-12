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
import { Textarea } from "@ui-sdk/react/textarea";
import { ChevronDown, Volume2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { ActionButton } from "@/shared/ui/action-button";
import { StudioSelect } from "@/shared/ui/studio-select";

const path = "/narration/settings";
const checkPath = `${path}/check`;
type Settings = paths[typeof path]["get"]["responses"][200]["content"]["application/json"];
type CheckedVoice =
  paths[typeof checkPath]["post"]["responses"][200]["content"]["application/json"];
type Provider = Settings["provider"];

const fieldClass = "min-h-9 w-full rounded-md border border-edge bg-canvas px-2.5 text-sm text-ink";

export function NarrationSettings() {
  const keyStatusId = useId();
  const samplePlayer = useRef<HTMLAudioElement>(null);
  const [settings, setSettings] = useState<Settings>();
  const [provider, setProvider] = useState<Provider>();
  const [model, setModel] = useState<string>();
  const [voice, setVoice] = useState<string>();
  const [instructions, setInstructions] = useState<string>();
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [checking, setChecking] = useState<"check" | "listen">();
  const [checked, setChecked] = useState<CheckedVoice>();
  const [saved, setSaved] = useState<"settings" | "key" | "removed">();
  const [removing, setRemoving] = useState(false);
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
  const voiceOptions = current?.voices;
  const replacement = modelId === configured.model ? configured.replacementModel : undefined;
  const replacementVoice =
    modelId === configured.model && selectedVoice === configured.voice
      ? configured.replacementVoice
      : undefined;
  const missingVoice =
    selectedVoice.trim() &&
    voiceOptions?.length &&
    !voiceOptions.some(({ id }) => id === selectedVoice.trim());
  const busy = saving || refreshing || Boolean(checking);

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
    instructions: gemini ? selectedInstructions : undefined,
    apiKey: newKey || undefined,
  };
  const keyStatus = newKey
    ? "Новый ключ ещё не сохранён"
    : configured.keySource === "local"
      ? "Ключ сохранён в Studio"
      : configured.keySource === "environment"
        ? "Ключ из окружения"
        : "API-ключ не задан";

  async function save(removeKey = false) {
    if (busy) return;
    setSaving(true);
    setSaved(undefined);
    setError("");
    try {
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

  async function check(mode: "check" | "listen") {
    if (busy) return;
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
    setError("");
    setVoice(value);
    setSaved(undefined);
    setChecked(undefined);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!removing) void save();
      }}
      className="rounded-xl border border-edge bg-canvas/40 p-4"
    >
      <fieldset disabled={busy} className="grid min-w-0 gap-4">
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
              setRemoving(false);
              setModel(undefined);
              setVoice(undefined);
              setInstructions(undefined);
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
                setError("");
                setApiKey(value);
                setRemoving(false);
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
          {gemini && (
            <p className="text-xs text-subtle">
              <a
                className="text-focus underline"
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
              >
                Получить ключ в Google AI Studio
              </a>{" "}
              или задать GEMINI_API_KEY в окружении. Оставьте поле пустым, чтобы сохранить текущий
              ключ.
            </p>
          )}
          {configured.keySource === "local" &&
            !newKey &&
            (removing ? (
              <div className="flex flex-wrap gap-2">
                <p className="text-xs text-subtle">
                  Studio удалит локальный ключ {configured.label} и сохранит выбранные настройки.
                  Если в окружении есть ключ, Studio будет использовать его.
                </p>
                <ActionButton
                  className="text-xs text-danger"
                  data-agent-confirm="Удаляет ключ и сохраняет настройки озвучки"
                  onClick={() => save(true)}
                >
                  Подтвердить удаление
                </ActionButton>
                <ActionButton className="text-xs" onClick={() => setRemoving(false)}>
                  Отмена
                </ActionButton>
              </div>
            ) : (
              <ActionButton
                className="justify-self-start text-xs"
                onClick={() => setRemoving(true)}
              >
                Удалить ключ
              </ActionButton>
            ))}
        </div>
        <div className="grid gap-1.5 text-xs text-subtle">
          <CatalogField
            label="Модель озвучки"
            placeholder="По умолчанию"
            trigger="Показать подсказки моделей"
            options={configured.models}
            value={selectedModel}
            onChange={changeModel}
          />
          {modelId && (replacement || !current) && (
            <div className="grid justify-items-start gap-1">
              <p>
                Модели нет в текущем каталоге. Можно оставить свой идентификатор или выбрать замену.
              </p>
              <ActionButton
                className="max-w-full whitespace-normal! text-xs wrap-anywhere"
                onClick={() => changeModel(replacement ?? configured.defaultModel)}
              >
                Выбрать {replacement ?? configured.defaultModel}
              </ActionButton>
            </div>
          )}
          <div className="flex items-center gap-2">
            <ActionButton
              className="text-xs"
              disabled={!configured.hasKey || Boolean(newKey)}
              onClick={refreshCatalog}
            >
              {refreshing ? "Обновляем…" : "Обновить каталог"}
            </ActionButton>
            <span role="status">
              {configured.catalogStatus === "available"
                ? "Каталог обновлён"
                : configured.catalogStatus === "unavailable"
                  ? "API недоступен. Используем встроенный каталог."
                  : "Встроенный каталог"}
            </span>
          </div>
        </div>
        <div className="grid gap-1.5 text-xs text-subtle">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
            {voiceOptions?.length ? (
              <CatalogField
                key={selectedProvider + "/" + modelId}
                label="Голос"
                placeholder="Выберите или введите голос"
                trigger="Показать подсказки голосов"
                options={voiceOptions}
                value={selectedVoice}
                onChange={changeVoice}
              />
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
          {(replacementVoice || Boolean(missingVoice)) && (
            <div className="grid justify-items-start gap-1">
              <p>
                Голоса нет в каталоге. Выберите другой из списка или оставьте свой идентификатор.
              </p>
              {replacementVoice && (
                <ActionButton
                  className="max-w-full whitespace-normal! text-xs wrap-anywhere"
                  onClick={() => changeVoice(replacementVoice)}
                >
                  Выбрать {replacementVoice}
                </ActionButton>
              )}
            </div>
          )}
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
        {gemini && (
          <div className="grid gap-1.5 text-xs text-subtle">
            <label className="grid gap-1">
              Инструкция диктору
              <Textarea
                className={fieldClass + " py-2"}
                rows={2}
                maxLength={2000}
                placeholder="Например, читайте спокойно, с короткими паузами."
                value={selectedInstructions}
                onValueChange={(value) => {
                  setError("");
                  setInstructions(value);
                  setSaved(undefined);
                  setChecked(undefined);
                }}
              />
            </label>
            <p>Инструкция задаёт манеру чтения и не входит в текст диктора.</p>
            <p>
              Подключение проверяется без синтеза. Прослушивание образца расходует квоту Gemini.
            </p>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3 border-t border-edge pt-4">
          <ActionButton intent="primary" type="submit" disabled={busy || removing}>
            {saving ? "Сохраняем…" : "Сохранить настройки"}
          </ActionButton>
          <ActionButton onClick={() => check("check")} disabled={Boolean(checking) || !hasKey}>
            {gemini
              ? checking === "check"
                ? "Проверяем подключение…"
                : "Проверить подключение"
              : checking === "check"
                ? "Проверяем озвучку…"
                : "Проверить ключ"}
          </ActionButton>
          {saved && (
            <p role="status" className="text-sm text-success">
              {saved === "removed"
                ? "Локальный ключ удалён."
                : saved === "key"
                  ? "API-ключ и настройки сохранены."
                  : "Настройки сохранены."}
            </p>
          )}
        </div>
        {checked && !sample && (
          <p role="status" className="wrap-anywhere text-sm text-success">
            {checked.verification === "connection" ? (
              "Есть доступ к API Gemini. Синтез речи не проверялся."
            ) : (
              <>
                Озвучка работает. Тестовая фраза создана голосом {checked.voice} на модели{" "}
                {checked.model}.
              </>
            )}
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

function CatalogField({
  label,
  placeholder,
  trigger,
  options,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  trigger: string;
  options: { id: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const [browse, setBrowse] = useState(false);
  return (
    <Autocomplete
      value={value}
      onOpenChange={(open, details) => setBrowse(open && details.reason === "trigger-press")}
      onValueChange={(next) => {
        setBrowse(false);
        onChange(next);
      }}
      filter={browse ? false : "contains"}
    >
      <div className="grid gap-1">
        <AutocompleteLabel>{label}</AutocompleteLabel>
        <div className="relative min-w-0">
          <AutocompleteInput
            className={`${fieldClass} pr-9`}
            placeholder={placeholder}
            maxLength={200}
          />
          <AutocompleteTrigger
            aria-label={trigger}
            className="absolute inset-y-0 right-0 grid w-9 cursor-pointer place-items-center rounded-r-md text-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
          >
            <ChevronDown aria-hidden="true" className="size-3.5" />
          </AutocompleteTrigger>
        </div>
      </div>
      <AutocompleteContent className="z-50 w-(--anchor-width) max-w-(--available-width) rounded-lg border border-edge bg-panel p-1 text-ink shadow-xl">
        <AutocompleteEmpty className="px-2.5 py-2 text-sm text-subtle">
          Можно ввести идентификатор вручную.
        </AutocompleteEmpty>
        <AutocompleteList className="max-h-52 overflow-y-auto overscroll-contain">
          {options.map(({ id, label }) => (
            <AutocompleteItem
              key={id}
              value={id}
              label={id}
              keywords={[label]}
              className="cursor-pointer rounded-md px-2.5 py-1.5 text-sm wrap-anywhere data-highlighted:bg-control-hover"
            >
              {label !== id && <span className="block font-medium">{label}</span>}
              {id}
            </AutocompleteItem>
          ))}
        </AutocompleteList>
      </AutocompleteContent>
    </Autocomplete>
  );
}
