import { digest } from "../persistence/digests";
import type { NarrationDialogueSnapshot } from "./dialogue-contract";
import { NarrationFragmentError } from "../providers/request-error";
import {
  firstUnchangedFragment,
  narrationScript,
  replaceNarrationSpeech,
  spokenNarrationText,
} from "./script";
import { speechTokens } from "../timing/cues";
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
const sentences = new Intl.Segmenter("ru", { granularity: "sentence" });
const words = new Intl.Segmenter("ru", { granularity: "word" });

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
  if (!candidates.size) return (text: string) => ({ synthesisText: text, pronunciation: [] });
  const names = [...candidates.keys()]
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const look = String.raw`[\p{L}\p{M}\p{N}_]`;
  const pattern = new RegExp(`(?<!${look})(?:${names.join("|")})(?!${look})`, "giu");
  return (text: string) => {
    const applied = new Set<NarrationPronunciation>();
    const synthesisText = replaceNarrationSpeech(text, (speech) =>
      speech.replace(pattern, (match) => {
        const rule = candidates.get(match.toLowerCase());
        if (!rule) return match;
        applied.add(rule);
        return rule.pronunciation;
      }),
    );
    return { synthesisText, pronunciation: [...applied] };
  };
}

function anchoredParagraphs(
  text: string,
  previous: NarrationFragmentPlan | undefined,
  breaks: readonly number[],
) {
  function paragraphs(value: string) {
    return value
      .split(/\n(?:[\t ]*\n)+/u)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  function partsBetween(from: number, to: number) {
    const limits = [from, ...breaks.filter((offset) => offset > from && offset < to), to];
    return limits.slice(1).flatMap((end, index) => paragraphs(text.slice(limits[index], end)));
  }
  const parts: string[] = [];
  let end = 0;
  for (const fragment of previous?.fragments ?? []) {
    const planningText = fragment.planningText ?? fragment.text;
    const start = text.indexOf(planningText, end);
    if (start < 0) continue;
    const after = start + planningText.length;
    if (
      (start && !/\s/u.test(text[start - 1]!)) ||
      (after < text.length && !/\s/u.test(text[after]!))
    )
      continue;
    parts.push(...partsBetween(end, start), planningText);
    end = after;
  }
  return parts.concat(partsBetween(end, text.length));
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
  const target = (value: string) =>
    fits(value) && [...words.segment(value)].filter(({ isWordLike }) => isWordLike).length <= 130;
  const parts: string[] = [];
  if (
    script.trim() &&
    !pauses.length &&
    target(script) &&
    (!previous || previous.fragments.length < 2)
  ) {
    parts.push(script);
  } else {
    for (const paragraph of anchoredParagraphs(
      script,
      forceNew ? undefined : previous,
      pauses.map(({ offset }) => offset),
    )) {
      let pending = "";
      for (const { segment } of sentences.segment(paragraph)) {
        const sentence = segment.trim();
        if (!sentence) continue;
        const next = pending + segment;
        if (pending && !target(next)) {
          parts.push(pending.trim());
          pending = "";
        }
        if (fits(sentence)) {
          pending += segment;
          continue;
        }
        // Split an oversized sentence at word boundaries, or by code point for
        // a single oversized word. Never split a surrogate pair.
        for (const word of sentence.split(/\s+/u)) {
          const joined = pending ? pending + " " + word : word;
          if (fits(joined)) {
            pending = joined;
            continue;
          }
          if (pending) parts.push(pending);
          pending = "";
          if (fits(word)) {
            pending = word;
            continue;
          }
          for (const point of word) {
            if (pending && !fits(pending + point)) {
              parts.push(pending);
              pending = "";
            }
            pending += point;
          }
        }
        if (pending) parts.push(pending.trim());
        pending = "";
      }
      if (pending) parts.push(pending.trim());
    }
  }

  const occurrences = new Map<string, number>();
  const previousTakes = new Map(previous?.fragments.map(({ id, takeKey }) => [id, takeKey]));
  let cursor = 0;
  let pauseIndex = 0;
  let sourceDelta = 0;
  const fragments = parts.flatMap((part, index) => {
    const spoken: ReturnType<typeof replacePronunciation> & { spokenText?: string } =
      pronunciationFor(part);
    if (!spoken.synthesisText.trim()) return [];
    if (spoken.synthesisText.length > characterLimit)
      throw new NarrationFragmentError(
        "text",
        "Произношение слова превышает предел длины фрагмента. Сократите правило в словаре.",
      );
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
