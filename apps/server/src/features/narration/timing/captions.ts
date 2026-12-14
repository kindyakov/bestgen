import { spokenNarrationText } from "../fragments/script";
import type { TimedWord } from "../providers/adapters/contract";

// Display only. These estimates must never reach speech recognition or cue resolution.
export function estimateCaptions(text: string, duration: number, start = 0): TimedWord[] {
  const words = spokenNarrationText(text.replace(/\[pause:[^\]]+\]/gi, " ")).match(/\S+/gu) ?? [];
  const unit = duration / Math.max(1, words.length);
  return words.map((word, i) => ({ word, start: start + unit * i, end: start + unit * (i + 1) }));
}
