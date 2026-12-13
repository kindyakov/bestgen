import { speechProviderForSettings, type NarrationSettingsInput } from "./settings/studio";
import { synthesizeSpeech } from "./synthesis";
import { scheduleNarrationRequest } from "./queue";

export async function checkNarrationSettings(
  { includeAudio, ...input }: NarrationSettingsInput & { includeAudio?: boolean },
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<{
  model: string;
  voice: string;
  verification?: "connection" | "synthesis";
  audioBase64?: string;
  audioMime?: "audio/wav" | "audio/mpeg";
}> {
  const settings = await speechProviderForSettings(input);
  const { adapter, token, model, voice } = settings;
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
  if (!includeAudio && adapter.checkConnection) {
    if (!token) throw new Error(`Укажите API-ключ ${adapter.name} в настройках озвучки.`);
    await adapter.checkConnection(model, { token, fetcher, signal: timeout });
    return { model, voice, verification: "connection" as const };
  }
  const audio = await scheduleNarrationRequest(settings.id, timeout, () =>
    synthesizeSpeech("Проверка озвучки.", fetcher, settings, timeout),
  );
  const audioMime: "audio/wav" | "audio/mpeg" =
    audio.extension === "wav" ? "audio/wav" : "audio/mpeg";
  return {
    model: settings.model,
    voice: settings.voice,
    ...(adapter.checkConnection && { verification: "synthesis" as const }),
    ...(includeAudio && {
      audioBase64: Buffer.from(audio.bytes).toString("base64"),
      audioMime,
    }),
  };
}
