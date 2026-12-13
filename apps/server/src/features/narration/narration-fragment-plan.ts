import { createHash } from "node:crypto";
import { NarrationFragmentError } from "./narration-fragment-error";

type Provider = "routerai" | "polza" | "gemini";
export type NarrationPronunciation = { word: string; pronunciation: string };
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
  text: string;
  synthesisText: string;
  pronunciation: NarrationPronunciation[];
};
export type NarrationFragmentPlan = Voice & {
  hash: string;
  fragments: NarrationFragment[];
};
const sentences = new Intl.Segmenter("ru", { granularity: "sentence" });
const words = new Intl.Segmenter("ru", { granularity: "word" });

function digest(...values: unknown[]) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

function pronunciationResolver(rules: readonly NarrationPronunciation[]) {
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
    const synthesisText = text.replace(pattern, (match) => {
      const rule = candidates.get(match.toLowerCase());
      if (!rule) return match;
      applied.add(rule);
      return rule.pronunciation;
    });
    return { synthesisText, pronunciation: [...applied] };
  };
}

function anchoredParagraphs(text: string, previous: NarrationFragmentPlan | undefined) {
  function paragraphs(value: string) {
    return value
      .split(/\n(?:[\t ]*\n)+/u)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  if (!previous || previous.fragments.length < 2) return paragraphs(text);
  const parts: string[] = [];
  let end = 0;
  for (const fragment of previous.fragments) {
    const start = text.indexOf(fragment.text, end);
    if (start < 0) continue;
    const after = start + fragment.text.length;
    if (
      (start && !/\s/u.test(text[start - 1]!)) ||
      (after < text.length && !/\s/u.test(text[after]!))
    )
      continue;
    parts.push(...paragraphs(text.slice(end, start)), fragment.text);
    end = after;
  }
  return parts.concat(paragraphs(text.slice(end)));
}

export function planNarrationFragments({
  text,
  provider,
  model,
  voice,
  instructions,
  instructionField,
  pronunciation = [],
  previous,
  forceNew,
}: Voice & {
  text: string;
  pronunciation?: readonly NarrationPronunciation[];
  previous?: NarrationFragmentPlan;
  forceNew?: string;
}): NarrationFragmentPlan {
  const source = text.trim().replace(/\r\n?/g, "\n");
  const settings = {
    provider,
    model,
    voice,
    ...(instructions && { instructions, ...(instructionField && { instructionField }) }),
  };
  const pronunciationFor = pronunciationResolver(pronunciation);
  // Aim for roughly one minute at 130 words/minute. The character guard also
  // bounds inputs that word segmentation counts poorly, such as code or CJK.
  // DashScope Qwen3 Flash has a stricter 600-character input limit.
  const characterLimit = /qwen3-tts-flash/i.test(model) ? 600 : 1_000;
  const fits = (value: string) => {
    const { synthesisText } = pronunciationFor(value.trim());
    return synthesisText.length <= characterLimit;
  };
  const target = (value: string) =>
    fits(value) && [...words.segment(value)].filter(({ isWordLike }) => isWordLike).length <= 130;
  const parts: string[] = [];
  if (source && target(source) && (!previous || previous.fragments.length < 2)) {
    parts.push(source);
  } else {
    for (const paragraph of anchoredParagraphs(source, previous)) {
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
  const fragments = parts.map((part) => {
    const spoken = pronunciationFor(part);
    if (spoken.synthesisText.length > characterLimit)
      throw new NarrationFragmentError(
        "text",
        "Произношение слова превышает предел длины фрагмента. Сократите правило в словаре.",
      );
    const fingerprint = digest(settings, spoken.synthesisText);
    const occurrence = occurrences.get(fingerprint) ?? 0;
    occurrences.set(fingerprint, occurrence + 1);
    const id = digest(fingerprint, occurrence);
    const takeKey = forceNew ? digest(id, forceNew) : (previousTakes.get(id) ?? id);
    return { id, takeKey, text: part, ...spoken };
  });
  const applied = fragments.flatMap((fragment) => fragment.pronunciation);
  const effective = pronunciationResolver(applied)(source);
  return { ...settings, hash: digest(settings, source, effective.synthesisText), fragments };
}
