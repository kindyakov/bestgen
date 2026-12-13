import { Input } from "@ui-sdk/react/input";
import { Trash2 } from "lucide-react";
import { useId, type ReactNode } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import type { VoiceSettings } from "./use-voice-settings";

export function ProviderKey({
  settings,
  children,
}: {
  children: ReactNode;
  settings: NonNullable<VoiceSettings["keyField"]>;
}) {
  const { apiKey, configured, gemini, removing, setRemoving, changeKey, save } = settings;
  const keyStatusId = useId();

  const newKey = apiKey.trim();

  const keyStatus = newKey
    ? "Новый ключ ещё не сохранён"
    : configured.keySource === "local"
      ? "Ключ сохранён в Studio"
      : configured.keySource === "environment"
        ? "Ключ из окружения"
        : "API-ключ не задан";

  return (
    <div className="grid gap-1.5">
      <label className="grid gap-1 text-xs text-subtle">
        API-ключ
        <Input
          aria-describedby={keyStatusId}
          className="min-h-9 w-full rounded-md border border-edge bg-canvas px-2.5 text-sm text-ink"
          type="password"
          autoComplete="off"
          data-agent-secret
          maxLength={2048}
          value={apiKey}
          placeholder={
            configured.hasKey ? "Введите новый ключ для замены" : "Введите ключ провайдера"
          }
          onValueChange={changeKey}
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
          </a>
          {configured.hasKey && " · Пустое поле сохраняет текущий ключ."}
        </p>
      )}
      {removing ? (
        <div className="flex flex-wrap gap-2">
          <p className="text-xs text-subtle">
            Studio удалит локальный ключ {configured.label} и сохранит выбранные настройки. Если в
            окружении есть ключ, Studio будет использовать его.
          </p>
          <ActionButton
            intent="danger"
            className="whitespace-normal!"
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
        <div className="mt-1 flex items-center justify-between gap-2">
          {children}
          {configured.keySource === "local" && !newKey && (
            <ActionButton
              intent="quiet"
              className="shrink-0 px-2! text-danger! enabled:hover:bg-danger/10!"
              onClick={() => setRemoving(true)}
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Удалить ключ
            </ActionButton>
          )}
        </div>
      )}
    </div>
  );
}
