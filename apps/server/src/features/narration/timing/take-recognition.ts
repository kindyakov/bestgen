import type { FragmentTakeAudio } from "../persistence/takes";
import { speechAdapters } from "../providers/adapters/registry";
import { speechProvider } from "../providers/settings/studio";
import { speechWords } from "./cues";
import { recognizeSpeechWords } from "./word-cache";

export const unknownRecognitionProvider =
  "Не удалось определить провайдера записи для получения меток слов.";

export function recognitionProviderNames(
  providers: Iterable<NonNullable<FragmentTakeAudio["provider"]>>,
) {
  return [...new Set(providers)].map((provider) => speechAdapters[provider].name);
}

export class TakeRecognitionUnavailable extends Error {}

export async function recognizeTakeWords(
  take: FragmentTakeAudio,
  fetcher: typeof fetch,
  signal?: AbortSignal,
) {
  if (!take.provider) throw new TakeRecognitionUnavailable(unknownRecognitionProvider);
  const settings = await speechProvider(take.provider);
  if (!settings.token)
    throw new TakeRecognitionUnavailable(
      `Укажите API-ключ ${settings.adapter.name} в настройках озвучки.`,
    );
  return recognizeSpeechWords(take.path, (audio) =>
    speechWords(audio, fetcher, settings, signal, take.extension),
  );
}
