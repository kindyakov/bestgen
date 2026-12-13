import type { TimedWord } from "./speech-adapters";
import { speechProvider } from "./speech-provider";

export async function speechWords(
  audio: Uint8Array<ArrayBuffer>,
  fetcher: typeof fetch = fetch,
  settings?: Awaited<ReturnType<typeof speechProvider>>,
  signal?: AbortSignal,
) {
  const { adapter, token } = settings ?? (await speechProvider());
  if (!token) throw new Error(`Укажите API-ключ ${adapter.name} в настройках озвучки.`);
  return adapter.transcribe({ token, audio, fetcher, signal });
}

export function speechTokens(text: string) {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .replaceAll("ё", "е")
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

export function resolveSpeechCues(
  cues: readonly string[],
  words: readonly TimedWord[],
  duration: number,
  spokenCues?: ReadonlyMap<string, string>,
) {
  const spoken = words.flatMap((entry) =>
    speechTokens(entry.word).map((token) => ({ token, start: entry.start })),
  );
  return new Map(
    cues.map((cue) => {
      const phrase = speechTokens(spokenCues?.get(cue) ?? cue);
      const matches = spoken.filter(
        (entry, index) =>
          phrase.length > 0 &&
          entry.start < duration &&
          phrase.every((token, offset) => spoken[index + offset]?.token === token),
      );
      const [match] = matches;
      if (!match || matches.length !== 1)
        throw new Error(
          `Фраза «${cue}» ${matches.length ? "повторяется" : "не найдена"} в озвучке. Укажите уникальную фразу из записи.`,
        );
      return [cue, match.start] as const;
    }),
  );
}
