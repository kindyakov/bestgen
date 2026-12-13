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
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import { VoiceSamples } from "./voice-samples";
import type { VoiceSettings } from "./use-voice-settings";

const fieldClass = "min-h-9 w-full rounded-md border border-edge bg-canvas px-2.5 text-sm text-ink";

export function VoiceCatalog({ settings }: { settings: NonNullable<VoiceSettings["catalog"]> }) {
  const {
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
  } = settings;
  const {
    provider: selectedProvider,
    model: selectedModel,
    voice: selectedVoice,
    apiKey: newKey,
  } = formValues;
  const modelId = selectedModel.trim();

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

  const modelPage =
    selectedProvider === "routerai" && /^[\w.-]+\/[\w.-]+$/.test(modelId)
      ? `https://routerai.ru/models/${modelId}`
      : undefined;

  return (
    <>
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
        <VoiceSamples params={formValues} voices={voiceOptions} onChoose={changeVoice}>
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
        </VoiceSamples>
        {(replacementVoice || Boolean(missingVoice)) && (
          <div className="grid justify-items-start gap-1">
            <p>Голоса нет в каталоге. Выберите другой из списка или оставьте свой идентификатор.</p>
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
      {supportsInstructions && (
        <div className="grid gap-1.5 text-xs text-subtle">
          <label className="grid gap-1">
            Инструкция диктору
            <Textarea
              className={fieldClass + " py-2"}
              rows={2}
              maxLength={2000}
              placeholder="Например, читайте спокойно, с короткими паузами."
              value={selectedInstructions}
              onValueChange={changeInstructions}
            />
          </label>
          <p>Инструкция задаёт манеру чтения и не входит в текст диктора.</p>
        </div>
      )}
      {current?.capabilities.audioTags && (
        <p className="text-xs text-subtle">
          В тексте диктора можно указать интонацию или паузу в квадратных скобках, например [pause].
        </p>
      )}
    </>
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
