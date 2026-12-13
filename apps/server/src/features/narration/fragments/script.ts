import { NarrationFragmentError } from "../providers/request-error";
type Pause = { offset: number; duration: number; sourceEnd: number; scriptEnd: number };
const pauseTag = /[^\S\n]*\[pause:([^\]\n]+)\][^\S\n]*/giu;
const audioTags =
  /\[(?:whispers|whispering|excited|angry|sad|sarcastic|calm|laughs?|chuckles?|sighs?|gasps?|cough|breath|short pause|long pause)\]|<(?:whispers|whispering|laughs?|laughter|chuckles?|sighs?|gasps?|cough|breath|short pause|long pause)>/giu;

export function narrationScript(source: string) {
  const pauses: Pause[] = [];
  let text = "";
  let end = 0;
  for (const match of source.matchAll(pauseTag)) {
    const raw = match[1]!.trim();
    const duration = Number(raw);
    if (
      !/^\d+(?:\.\d+)?$/u.test(raw) ||
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > 7200
    )
      throw new NarrationFragmentError(
        "text",
        "Проверьте длительность точной паузы, например [pause:1.5].",
      );
    const start = match.index;
    const next = start + match[0].length;
    text += source.slice(end, start);
    const offset = text.length;
    const whitespace = /^\s/u.test(match[0]) || /\s$/u.test(match[0]);
    if (whitespace && /[^\s]/u.test(text.at(-1) ?? "") && /[^\s\p{P}]/u.test(source[next] ?? ""))
      text += " ";
    pauses.push({ offset, duration, sourceEnd: next, scriptEnd: text.length });
    end = next;
  }
  text += source.slice(end);
  return { text, pauses };
}

export function spokenNarrationText(text: string) {
  return text.replace(audioTags, " ");
}

export function replaceNarrationSpeech(
  text: string,
  replace: (speech: string, offset: number) => string,
) {
  let result = "";
  let end = 0;
  for (const match of text.matchAll(audioTags)) {
    result += replace(text.slice(end, match.index), end) + match[0];
    end = match.index + match[0].length;
  }
  return result + replace(text.slice(end), end);
}

export function firstUnchangedFragment(text: string, fragment: string, start: number) {
  const exact = text.indexOf(fragment, start);
  if (exact !== -1) return { start: exact, end: exact + fragment.length };
  // The fragment planner can collapse whitespace when splitting an oversized sentence.
  const pattern = new RegExp(
    fragment
      .split(/\s+/u)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("\\s+"),
    "gu",
  );
  pattern.lastIndex = start;
  const match = pattern.exec(text);
  if (match) return { start: match.index, end: pattern.lastIndex };
}
