import { digest } from "../../../infrastructure/digests";
import type { NarrationDialogueSnapshot } from "./dialogue-contract";
import { NarrationFragmentError } from "../providers/request-error";
import {
  firstUnchangedFragment,
  narrationScript,
  replaceNarrationSpeech,
  spokenNarrationText,
} from "./script";
import { speechTokens } from "../timing/cues";
import { oversizedPronunciation, segmentNarration } from "./segmentation";
type Provider = "routerai" | "polza" | "gemini";
export type NarrationPronunciation = { word: string; pronunciation: string };
export type NarrationTakeReference = { fragmentId: string; id: string };
type Voice = {
  provider: Provider;
  model: string;
  voice: string;
  instructions?: string;
  instructionField?: "instructions" | "speech_metadata.style";
};
export type NarrationFragment = {
  id: string;
  takeKey: string;
  selectedTake?: NarrationTakeReference;
  text: string;
  synthesisText: string;
  dialogue?: NarrationDialogueSnapshot;
  planningText?: string;
  spokenText?: string;
  pauses?: { duration: number; afterWords: number; at?: "start" | "end" }[];
  pronunciation: NarrationPronunciation[];
};
export type NarrationFragmentPlan = Voice & {
  hash: string;
  fragments: NarrationFragment[];
  maxTextLength?: number;
};
function hashPlanInputs(...values: unknown[]) {
  return digest(JSON.stringify(values));
}

export function pronunciationResolver(rules: readonly NarrationPronunciation[]) {
  const candidates = new Map(
    rules
      .map(({ word, pronunciation }) => ({
        word: word.trim(),
        pronunciation: pronunciation.trim(),
      }))
      .filter(({ word, pronunciation }) => word && pronunciation)
      .map((rule) => [rule.word.toLowerCase(), rule]),
  );
  const names = [...candidates.keys()]
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const look = String.raw`[\p{L}\p{M}\p{N}_]`;
  const pattern = new RegExp(`(?<!${look})(?:${names.join("|")})(?!${look})`, "giu");
  return (text: string, onMatch?: (start: number, end: number) => void) => {
    if (!candidates.size) return { synthesisText: text, pronunciation: [] };
    const applied = new Set<NarrationPronunciation>();
    const synthesisText = replaceNarrationSpeech(text, (speech, offset) =>
      speech.replace(pattern, (match, index: number) => {
        const rule = candidates.get(match.toLowerCase());
        if (!rule) return match;
        onMatch?.(offset + index, offset + index + match.length);
        applied.add(rule);
        return rule.pronunciation;
      }),
    );
    return { synthesisText, pronunciation: [...applied] };
  };
}

export function planNarrationFragments({
  text,
  provider,
  model,
  voice,
  instructions,
  instructionField,
  pronunciation = [],
  audioTags = false,
  maxTextLength,
  previous,
  forceNew,
}: Voice & {
  text: string;
  pronunciation?: readonly NarrationPronunciation[];
  audioTags?: boolean;
  maxTextLength?: number;
  previous?: NarrationFragmentPlan;
  forceNew?: string;
}): NarrationFragmentPlan {
  const source = text.trim().replace(/\r\n?/g, "\n");
  const { text: script, pauses } = narrationScript(source);
  const settings = {
    provider,
    model,
    voice,
    ...(instructions && { instructions, ...(instructionField && { instructionField }) }),
  };
  const replacePronunciation = pronunciationResolver(pronunciation);
  const pronunciationFor = (value: string) => {
    const spoken = replacePronunciation(value);
    const stripped = spokenNarrationText(spoken.synthesisText);
    if (stripped === spoken.synthesisText) return spoken;
    const spokenText = stripped.trim().replace(/[^\S\n]{2,}/gu, " ");
    return audioTags ? { ...spoken, spokenText } : { ...spoken, synthesisText: spokenText };
  };
  // Aim for roughly one minute at 130 words/minute. The character guard also
  // bounds inputs that word segmentation counts poorly, such as code or CJK.
  // DashScope Qwen3 Flash has a stricter 600-character input limit.
  const defaultLimit = /qwen3-tts-flash/i.test(model) ? 600 : 1_000;
  const characterLimit = Math.min(defaultLimit, maxTextLength ?? defaultLimit);
  const fits = (value: string) => {
    const { synthesisText } = pronunciationFor(value.trim());
    return synthesisText.length <= characterLimit;
  };
  const parts = segmentNarration({
    script,
    previous,
    forceNew,
    pauseOffsets: pauses.map(({ offset }) => offset),
    fits,
    boundaryGuard() {
      // Break only between complete matches, including rules that span words or
      // sentence boundaries. Offsets refer to the unmodified script.
      const protectedCuts = new Uint8Array(script.length + 1);
      replacePronunciation(script, (start, end) => protectedCuts.fill(1, start + 1, end));
      return (offset: number) => !protectedCuts[offset];
    },
  });

  const occurrences = new Map<string, number>();
  const previousTakes = new Map(previous?.fragments.map(({ id, takeKey }) => [id, takeKey]));
  let cursor = 0;
  let pauseIndex = 0;
  let sourceDelta = 0;
  const fragments = parts.flatMap((part, index) => {
    const spoken: ReturnType<typeof replacePronunciation> & { spokenText?: string } =
      pronunciationFor(part);
    if (!spoken.synthesisText.trim()) return [];
    if (spoken.synthesisText.length > characterLimit) throw oversizedPronunciation();
    const fingerprint = hashPlanInputs(settings, spoken.synthesisText);
    const occurrence = occurrences.get(fingerprint) ?? 0;
    occurrences.set(fingerprint, occurrence + 1);
    const id = hashPlanInputs(fingerprint, occurrence);
    const takeKey = forceNew ? hashPlanInputs(id, forceNew) : (previousTakes.get(id) ?? id);
    if (!pauses.length) return [{ id, takeKey, text: part, ...spoken }];
    const span = firstUnchangedFragment(script, part, cursor);
    if (!span)
      throw new NarrationFragmentError("text", "Не удалось сопоставить паузу с текстом диктора.");
    cursor = span.end;
    const originalStart = span.start + sourceDelta;
    const fragmentPauses: NonNullable<NarrationFragment["pauses"]> = [];
    while (pauseIndex < pauses.length) {
      const pause = pauses[pauseIndex]!;
      if (pause.offset > span.end && index < parts.length - 1) break;
      pauseIndex++;
      const { offset, duration, sourceEnd, scriptEnd } = pause;
      sourceDelta = sourceEnd - scriptEnd;
      if (offset <= span.start) fragmentPauses.push({ duration, afterWords: 0, at: "start" });
      else if (offset >= span.end) fragmentPauses.push({ duration, afterWords: 0, at: "end" });
      else {
        const before = script.slice(span.start, offset);
        const after = script.slice(offset, span.end);
        const beforeWords = speechTokens(
          spokenNarrationText(pronunciationFor(before).synthesisText),
        );
        const afterWords = speechTokens(spokenNarrationText(pronunciationFor(after).synthesisText));
        const whole = speechTokens(spoken.spokenText ?? spoken.synthesisText).join(" ");
        const afterWordsIndex =
          [...beforeWords, ...afterWords].join(" ") === whole &&
          beforeWords.length &&
          afterWords.length
            ? beforeWords.length
            : -1;
        fragmentPauses.push({ duration, afterWords: afterWordsIndex });
      }
    }
    const text = source.slice(originalStart, span.end + sourceDelta).trim();
    return [
      {
        id,
        takeKey,
        text,
        planningText: part,
        ...(fragmentPauses.length && { pauses: fragmentPauses }),
        ...spoken,
      },
    ];
  });
  if (!fragments.length)
    throw new NarrationFragmentError("text", "Добавьте слова в текст диктора.");
  const applied = fragments.flatMap((fragment) => fragment.pronunciation);
  const effective = pronunciationResolver(applied)(source);
  const hash =
    source === script &&
    fragments.every(({ spokenText }) => !spokenText) &&
    spokenNarrationText(source) === source
      ? hashPlanInputs(settings, source, effective.synthesisText)
      : hashPlanInputs(
          settings,
          source,
          fragments.map(({ synthesisText }) => synthesisText),
        );
  return { ...settings, hash, fragments, maxTextLength };
}
