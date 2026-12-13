import { z } from "zod";
import type { FragmentTakeAudio } from "../persistence/takes";
import { readSpeechWords } from "./word-cache";
import type { TimedWord } from "../providers/adapters/contract";
import {
  recognizeTakeWords,
  TakeRecognitionUnavailable,
  unknownRecognitionProvider,
} from "./take-recognition";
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
  recognize: boolean,
  signal?: AbortSignal,
) {
  const alignments = [];
  for (const [sourceIndex, source] of takes.entries()) {
    signal?.throwIfAborted();
    const activeRanges = ranges.filter((range) => range.sourceIndex === sourceIndex);
    if (!activeRanges.length) continue;
    const cached = await readSpeechWords(source.path);
    if (!cached && !recognize) return;
    if (!cached && !source.provider)
      throw new NarrationTimingIssue(unknownRecognitionProvider, false);
    alignments.push({ source, activeRanges, cached });
  }
  const words: TimedWord[] = [];
  for (const { source, activeRanges, cached } of alignments) {
    signal?.throwIfAborted();
    let recognized = cached;
    if (!recognized) {
      try {
        recognized = await recognizeTakeWords(source, fetch, signal);
      } catch (error) {
        if (error instanceof TakeRecognitionUnavailable)
          throw new NarrationTimingIssue(error.message, false);
        throw error;
      }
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
