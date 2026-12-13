"use client";
import { Pronunciation } from "./pronunciation";
import { ActionButton } from "@/shared/ui/action-button";
import { StudioSelect } from "@/shared/ui/studio-select";
import { VoiceCatalog } from "./voice-catalog";
import { ProviderKey } from "./provider-key";
import { NarrationStorage } from "./narration-storage";
import { useVoiceSettings, type VariantEditor } from "./use-voice-settings";

export function NarrationSettings({ variant }: { variant?: VariantEditor }) {
  const settings = useVoiceSettings(variant);
  const { error } = settings;
  if (settings.status === "loading")
    return error ? (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>

        <ActionButton onClick={settings.retry}>Повторить</ActionButton>
      </div>
    ) : (
      <p role="status" className="text-sm text-subtle">
        Загружаем настройки озвучки…
      </p>
    );

  const {
    busy,
    removing,
    saving,
    saved,
    checking,
    checked,
    hasKey,
    gemini,
    providers,
    selectedProvider,
    save,
    check,
  } = settings;
  const voiceForm = (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!removing) void save();
      }}
    >
      <fieldset disabled={busy} className="grid min-w-0 gap-4">
        {!variant && <legend className="mb-4 text-base font-semibold">Озвучка</legend>}
        <div className="grid gap-1 text-xs text-subtle">
          <span>Провайдер</span>
          <StudioSelect
            label="Провайдер озвучки"
            className="w-full"
            value={selectedProvider}
            options={providers}
            onChange={settings.changeProvider}
          />
        </div>
        {!variant && <ProviderKey settings={settings.keyField} />}
        <VoiceCatalog settings={settings.catalog} />
        <div className="flex flex-wrap items-center gap-3 border-t border-edge pt-4">
          <ActionButton intent="primary" type="submit" disabled={busy || removing}>
            {saving ? "Сохраняем…" : variant ? "Сохранить для варианта" : "Сохранить настройки"}
          </ActionButton>
          {!variant && (
            <ActionButton onClick={() => check()} disabled={Boolean(checking) || !hasKey}>
              {gemini
                ? checking
                  ? "Проверяем подключение…"
                  : "Проверить подключение"
                : checking
                  ? "Проверяем озвучку…"
                  : "Проверить ключ"}
            </ActionButton>
          )}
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
        {checked && (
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
  return (
    <div className="rounded-xl border border-edge bg-canvas/40 p-4">
      {voiceForm}
      {!variant && (
        <>
          <Pronunciation disabled={busy} />
          <NarrationStorage />
        </>
      )}
    </div>
  );
}
