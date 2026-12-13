import type { TimedWord } from "../providers/adapters/contract";
import { speechProvider } from "../providers/settings/studio";
import { scheduleNarrationRequest } from "../providers/queue";
export async function speechWords(
  audio: Uint8Array<ArrayBuffer>,
  fetcher: typeof fetch = fetch,
  settings?: Awaited<ReturnType<typeof speechProvider>>,
  signal?: AbortSignal,
  extension?: "wav" | "mp3",
) {
  const { id, adapter, token } = settings ?? (await speechProvider());
  if (!token) throw new Error(`Укажите API-ключ ${adapter.name} в настройках озвучки.`);
  return scheduleNarrationRequest(id, signal, () =>
    adapter.transcribe({ token, audio, extension, fetcher, signal }),
  );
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
  cues: readonly { phrase: string; event: string }[],
  words: readonly TimedWord[],
  duration: number,
  spokenCues?: ReadonlyMap<string, string>,
) {
  const spoken = words.flatMap((entry) =>
    speechTokens(entry.word).map((token) => ({ token, start: entry.start })),
  );
  const starts = new Map<string, number>();
  const conflicts: string[] = [];
  for (const { phrase: cue, event } of cues) {
    if (starts.has(cue)) continue;
    const phrase = speechTokens(spokenCues?.get(cue) ?? cue);
    const matches = spoken.filter(
      (entry, index) =>
        phrase.length > 0 &&
        entry.start < duration &&
        phrase.every((token, offset) => spoken[index + offset]?.token === token),
    );
    const [match] = matches;
    if (!match || matches.length !== 1)
      conflicts.push(
        `${event}: фраза «${cue}» ${matches.length ? "повторяется" : "не найдена"} в озвучке.`,
      );
    else starts.set(cue, match.start);
  }
  if (conflicts.length)
    throw new Error(`${conflicts.join(" ")} Укажите уникальные фразы из записи.`);
  return starts;
}
