import { NarrationFragmentError } from "../providers/request-error";
import type { NarrationFragmentPlan } from "./plan";

const sentences = new Intl.Segmenter("ru", { granularity: "sentence" });
const words = new Intl.Segmenter("ru", { granularity: "word" });

type ScriptPart = { text: string; start: number };
type CanCut = (offset: number) => boolean;

function splitOnWhitespace(part: ScriptPart, separator: RegExp, canCut: CanCut) {
  const parts: ScriptPart[] = [];
  let start = 0;
  for (const match of part.text.matchAll(separator)) {
    const end = match.index;
    const next = end + match[0].length;
    if (!canCut(part.start + end) || !canCut(part.start + next)) continue;
    parts.push({ text: part.text.slice(start, end), start: part.start + start });
    start = next;
  }
  parts.push({ text: part.text.slice(start), start: part.start + start });
  return parts;
}

function trimPart({ text, start }: ScriptPart) {
  const left = text.trimStart();
  return { text: left.trimEnd(), start: start + text.length - left.length };
}

function anchoredParagraphs(
  text: string,
  previous: NarrationFragmentPlan | undefined,
  breaks: readonly number[],
  canCut: CanCut,
) {
  function partsBetween(from: number, to: number) {
    const limits = [
      from,
      ...breaks.filter((offset) => offset > from && offset < to && canCut(offset)),
      to,
    ];
    return limits.slice(1).flatMap((end, index) => {
      const start = limits[index]!;
      return splitOnWhitespace({ text: text.slice(start, end), start }, /\n(?:[\t ]*\n)+/gu, canCut)
        .map(trimPart)
        .filter((part) => part.text);
    });
  }
  const parts: ScriptPart[] = [];
  let end = 0;
  for (const fragment of previous?.fragments ?? []) {
    const planningText = fragment.planningText ?? fragment.text;
    const start = text.indexOf(planningText, end);
    if (start < 0) continue;
    const after = start + planningText.length;
    if (
      !canCut(start) ||
      !canCut(after) ||
      (start && !/\s/u.test(text[start - 1]!)) ||
      (after < text.length && !/\s/u.test(text[after]!))
    )
      continue;
    parts.push(...partsBetween(end, start), { text: planningText, start });
    end = after;
  }
  return parts.concat(partsBetween(end, text.length));
}

function segmentSentences(paragraph: ScriptPart, canCut: CanCut) {
  const parts: ScriptPart[] = [];
  for (const { index, segment } of sentences.segment(paragraph.text)) {
    const start = paragraph.start + index;
    if (canCut(start)) parts.push({ text: segment, start });
    else parts.at(-1)!.text += segment;
  }
  return parts;
}

function* atomicTextParts({ text, start }: ScriptPart, canCut: CanCut) {
  let end = start;
  let part = "";
  for (const point of text) {
    part += point;
    end += point.length;
    if (!canCut(end)) continue;
    yield part;
    part = "";
  }
}

export function oversizedPronunciation() {
  return new NarrationFragmentError(
    "text",
    "Произношение слова или фразы превышает предел длины фрагмента. Сократите правило в словаре.",
  );
}

export function segmentNarration({
  script,
  previous,
  forceNew,
  pauseOffsets,
  fits,
  boundaryGuard,
}: {
  script: string;
  previous?: NarrationFragmentPlan;
  forceNew?: string;
  pauseOffsets: readonly number[];
  fits: (text: string) => boolean;
  boundaryGuard: () => CanCut;
}) {
  const target = (value: string) =>
    fits(value) && [...words.segment(value)].filter(({ isWordLike }) => isWordLike).length <= 130;
  const parts: string[] = [];
  if (
    script.trim() &&
    !pauseOffsets.length &&
    target(script) &&
    (!previous || previous.fragments.length < 2)
  ) {
    parts.push(script);
  } else {
    const canCut = boundaryGuard();
    for (const paragraph of anchoredParagraphs(
      script,
      forceNew ? undefined : previous,
      pauseOffsets,
      canCut,
    )) {
      let pending = "";
      for (const segment of segmentSentences(paragraph, canCut)) {
        const sentencePart = trimPart(segment);
        const sentence = sentencePart.text;
        if (!sentence) continue;
        const next = pending + segment.text;
        if (pending && !target(next)) {
          parts.push(pending.trim());
          pending = "";
        }
        if (fits(sentence)) {
          pending += segment.text;
          continue;
        }
        // Split an oversized sentence at word boundaries, or by code point for
        // a single oversized word. Never split a surrogate pair.
        for (const wordPart of splitOnWhitespace(sentencePart, /\s+/gu, canCut)) {
          const word = wordPart.text;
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
          for (const point of atomicTextParts(wordPart, canCut)) {
            if (!fits(point)) throw oversizedPronunciation();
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
  return parts;
}
