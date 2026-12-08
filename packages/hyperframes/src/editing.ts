import {
  parseHtml as parse,
  extractCompositionMetadata as metadata,
  type TimelineElement,
} from "@hyperframes/core";
import { stampHfIdsInPlace } from "@hyperframes/parsers";
import { DOMParser as SourceParser } from "linkedom";
import {
  parse as parseDocument,
  parseFragment,
  serialize,
  type DefaultTreeAdapterTypes,
} from "parse5";

function parseWithDom<T>(operation: () => T) {
  if (typeof globalThis.DOMParser !== "undefined") return operation();
  Object.defineProperty(globalThis, "DOMParser", { value: SourceParser, configurable: true });
  try {
    return operation();
  } finally {
    Reflect.deleteProperty(globalThis, "DOMParser");
  }
}

export const parseHtml = (...args: Parameters<typeof parse>) => parseWithDom(() => parse(...args));
export function extractCompositionMetadata(html: string) {
  const parsed = parseWithDom(() => metadata(html));
  if (parsed.compositionDuration) return parsed;
  const root = find(parseDocument(html), (element) =>
    Boolean(attribute(element, "data-composition-id")),
  );
  const duration = root && Number(attribute(root, "data-duration"));
  return {
    ...parsed,
    compositionDuration: duration && Number.isFinite(duration) ? duration : null,
  };
}

export function updateElementInHtml(
  html: string,
  id: string,
  updates: Partial<TimelineElement> & { content?: string },
) {
  const source = stampHfIdsInPlace(html);
  const target = find(
    parseDocument(source, { sourceCodeLocationInfo: true }),
    (element) => attribute(element, "data-hf-id") === id || attribute(element, "id") === id,
  );
  const location = target?.sourceCodeLocation;
  if (!location?.startTag) throw new Error("Не найден исходный HTML элемента.");
  const replacements: { start: number; end: number; text: string }[] = [];
  for (const [name, value] of [
    ["data-start", updates.startTime],
    ["data-duration", updates.duration],
  ] as const) {
    if (value === undefined) continue;
    const span = location.attrs?.[name];
    const endOfTag = location.startTag.endOffset - 1;
    replacements.push({
      start: span?.startOffset ?? endOfTag,
      end: span?.endOffset ?? endOfTag,
      text: `${span ? "" : " "}${name}="${value}"`,
    });
  }
  if (updates.content !== undefined && location.endTag) {
    const escaped = updates.content
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    replacements.push({
      start: location.startTag.endOffset,
      end: location.endTag.startOffset,
      text: escaped,
    });
  }
  return replacements
    .sort((left, right) => right.start - left.start)
    .reduce(
      (result, change) => result.slice(0, change.start) + change.text + result.slice(change.end),
      source,
    );
}

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;

function find(node: Node, test: (element: Element) => boolean): Element | undefined {
  if ("attrs" in node && test(node)) return node;
  if ("childNodes" in node) {
    for (const child of node.childNodes) {
      const result = find(child, test);
      if (result) return result;
    }
  }
}

function attribute(element: Element, name: string) {
  return element.attrs.find((attribute) => attribute.name === name)?.value;
}

export function withNarration(source: string, media: string, duration: number, narration?: string) {
  const document = parseDocument(source);
  const root = find(document, (element) => Boolean(attribute(element, "data-composition-id")));
  if (!root) throw new Error("Композиция HyperFrames не найдена.");
  const previous = find(
    root,
    (element) => element.tagName === "audio" && attribute(element, "id") === "bestgen-narration",
  );
  if (previous?.parentNode)
    previous.parentNode.childNodes = previous.parentNode.childNodes.filter(
      (node) => node !== previous,
    );
  const durationAttribute = root.attrs.find((entry) => entry.name === "data-duration");
  if (narration) retimeForNarration(root, Number(durationAttribute?.value), duration, narration);
  if (durationAttribute) durationAttribute.value = String(duration);
  else root.attrs.push({ name: "data-duration", value: String(duration) });
  const audio = parseFragment("<audio></audio>").childNodes[0];
  if (!audio || !("attrs" in audio)) throw new Error("Не удалось подготовить дорожку.");
  for (const [name, value] of Object.entries({
    id: "bestgen-narration",
    src: media,
    "data-start": "0",
    "data-duration": String(duration),
    "data-track-index": "90",
    "data-volume": "1",
  }))
    audio.attrs.push({ name, value });
  audio.parentNode = root;
  root.childNodes.push(audio);
  return serialize(document);
}

function normalizedSpeech(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function retimeForNarration(
  root: Element,
  authoredDuration: number,
  duration: number,
  script: string,
) {
  const spoken = normalizedSpeech(script);
  const scale = authoredDuration > 0 ? duration / authoredDuration : 1;

  function visit(element: Element) {
    const start = element.attrs.find((item) => item.name === "data-start");
    const length = element.attrs.find((item) => item.name === "data-duration");
    if (start && /^\d+(?:\.\d+)?$/.test(start.value)) {
      const cue = normalizedSpeech(attribute(element, "data-bestgen-cue") ?? "");
      const location = cue ? spoken.indexOf(cue) : -1;
      const adjusted =
        location >= 0
          ? (location / Math.max(1, spoken.length)) * duration
          : Number(start.value) * scale;
      const placement = Math.max(0, Math.min(duration - 0.001, adjusted));
      start.value = String(placement);
      if (length && Number(length.value) > 0)
        length.value = String(
          Math.max(0.001, Math.min(duration - placement, Number(length.value) * scale)),
        );
    }
    for (const child of element.childNodes) if ("attrs" in child) visit(child);
  }

  for (const child of root.childNodes) if ("attrs" in child) visit(child);
}
