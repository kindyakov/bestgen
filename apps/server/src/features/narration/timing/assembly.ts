import { z } from "zod";
import type { FragmentTakeAudio } from "../persistence/takes";
import { readSpeechWords, recognizeSpeechWords } from "./word-cache";
import type { TimedWord } from "../providers/adapters/contract";
import type { speechProvider } from "../providers/settings/studio";
import { speechWords } from "./cues";
export const assemblyTiming = z.object({
  sourceIndex: z.number().int().nonnegative(),
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  outputStart: z.number().nonnegative(),
  outputEnd: z.number().nonnegative(),
});
export type AssemblyTiming = z.infer<typeof assemblyTiming>;

export class NarrationTimingIssue extends Error {
  constructor(
    message: string,
    readonly canRecognize: boolean,
  ) {
    super(message);
  }
}

export async function timingForTakes(
  takes: FragmentTakeAudio[],
  ranges: AssemblyTiming[],
  settings?: Awaited<ReturnType<typeof speechProvider>>,
  signal?: AbortSignal,
) {
  const words: TimedWord[] = [];
  for (const [sourceIndex, source] of takes.entries()) {
    signal?.throwIfAborted();
    const activeRanges = ranges.filter((range) => range.sourceIndex === sourceIndex);
    if (!activeRanges.length) continue;
    let recognized = await readSpeechWords(source.path);
    if (!recognized) {
      if (!settings) return;
      const { token, adapter } = settings;
      if (!token)
        throw new NarrationTimingIssue(
          `Укажите API-ключ ${adapter.name} в настройках озвучки.`,
          false,
        );
      recognized = await recognizeSpeechWords(source.path, (audio) =>
        speechWords(audio, fetch, settings, signal, source.extension),
      );
    }
    for (const entry of recognized) {
      const segment = activeRanges.find(({ start, end }) => entry.start < end && entry.end > start);
      if (!segment) continue;
      const { start, end, outputStart, outputEnd } = segment;
      const scale = (outputEnd - outputStart) / (end - start);
      words.push({
        word: entry.word,
        start: outputStart + (Math.max(start, entry.start) - start) * scale,
        end: outputStart + (Math.min(end, entry.end) - start) * scale,
      });
    }
  }
  return words.length ? words.sort((left, right) => left.start - right.start) : undefined;
}
