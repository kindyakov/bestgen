import {
  parseHtml as parse,
  extractCompositionMetadata as metadata,
  type TimelineElement,
} from "@hyperframes/core";
import { readMediaOffsetSeconds, readPlaybackRate, stampHfIdsInPlace } from "@hyperframes/parsers";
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

type SceneClip = Pick<TimelineElement, "id" | "name" | "startTime" | "duration" | "zIndex"> & {
  type: "scene";
};

export function parseEditableTimeline(html: string) {
  const source = stampHfIdsInPlace(html);
  const timeline = parseHtml(source);
  const document = new SourceParser().parseFromString(source, "text/html");
  const elements = document.querySelectorAll(
    "audio[data-hf-id],video[data-hf-id],div[data-hf-id][data-bestgen-scene]",
  ) as Iterable<{ getAttribute(name: string): string | null }>;
  const authored = new Map(
    Array.from(elements, (element) => [element.getAttribute("data-hf-id"), element]),
  );
  return {
    ...timeline,
    elements: timeline.elements.map(
      (
        clip,
      ): (TimelineElement | SceneClip) & {
        playbackStart?: number;
        playbackRate?: number;
      } => {
        const element = authored.get(clip.id);
        if (!element) return clip;
        const sceneName = element.getAttribute("data-bestgen-scene")?.trim();
        if (sceneName && clip.type === "text") {
          const { id, startTime, duration, zIndex } = clip;
          return { id, type: "scene", name: sceneName, startTime, duration, zIndex };
        }
        if (clip.type !== "audio" && clip.type !== "video") return clip;
        const readAttribute = (name: string) => element.getAttribute(name);
        return {
          ...clip,
          playbackStart: readMediaOffsetSeconds(readAttribute),
          playbackRate: readPlaybackRate(readAttribute),
        };
      },
    ),
  };
}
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
  updates: Partial<TimelineElement> & {
    content?: string;
    trackIndex?: number;
    playbackStart?: number;
  },
) {
  const source = stampHfIdsInPlace(html);
  const target = find(
    parseDocument(source, { sourceCodeLocationInfo: true }),
    (element) => attribute(element, "data-hf-id") === id || attribute(element, "id") === id,
  );
  const location = target?.sourceCodeLocation;
  if (!location?.startTag) throw new Error("Не найден исходный HTML элемента.");
  const replacements: { start: number; end: number; text: string }[] = [];
  const offsetAttribute = location.attrs?.["data-playback-start"]
    ? "data-playback-start"
    : "data-media-start";
  for (const [name, value] of [
    ["data-start", updates.startTime],
    ["data-duration", updates.duration],
    ["data-track-index", updates.trackIndex],
    [offsetAttribute, updates.playbackStart],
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

export function narrationCues(source: string) {
  const root = find(parseDocument(source), (element) =>
    Boolean(attribute(element, "data-composition-id")),
  );
  if (!root) throw new Error("Композиция HyperFrames не найдена.");
  const cues = new Set<string>();
  function collect(element: Element) {
    const cue = attribute(element, "data-bestgen-cue")?.trim();
    if (cue) {
      if (clipStart(element) === undefined)
        throw new Error(`У фразы «${cue}» должен быть числовой data-start.`);
      cues.add(cue);
    }
    if (!attribute(element, "data-composition-id")) {
      for (const child of element.childNodes) if ("attrs" in child) collect(child);
    }
  }
  for (const child of root.childNodes) if ("attrs" in child) collect(child);
  return [...cues];
}

export function withNarration(
  source: string,
  media: string,
  duration: number,
  timing?: { cueStarts: ReadonlyMap<string, number> },
) {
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
  if (timing)
    retimeMeasuredClips(root, Number(durationAttribute?.value), duration, timing.cueStarts);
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

function clipStart(element: Element) {
  const value = attribute(element, "data-start");
  if (value?.trim() && Number.isFinite(Number(value)) && Number(value) >= 0) return Number(value);
}

function retimeMeasuredClips(
  root: Element,
  authoredDuration: number,
  duration: number,
  cues: ReadonlyMap<string, number>,
) {
  const scale = authoredDuration > 0 ? duration / authoredDuration : 1;

  function visit(parent: Element) {
    const tracks = new Map<
      string,
      { element: Element; start: number; end: number; placed: number }[]
    >();
    for (const element of parent.childNodes) {
      if (!("attrs" in element)) continue;
      const start = clipStart(element);
      if (start !== undefined) {
        const cue = attribute(element, "data-bestgen-cue")?.trim();
        const measured = cue ? cues.get(cue) : undefined;
        if (cue && measured === undefined) throw new Error(`Нет метки времени для фразы «${cue}».`);
        const placed = measured ?? Math.min(Math.max(0, duration - 0.001), start * scale);
        const track = attribute(element, "data-track-index") ?? "0";
        const length = Number(attribute(element, "data-duration"));
        const clips = tracks.get(track) ?? [];
        clips.push({ element, start, end: start + length, placed });
        tracks.set(track, clips);
      }
      if (!attribute(element, "data-composition-id")) visit(element);
    }

    for (const track of tracks.values()) {
      track.sort((left, right) => left.start - right.start);
      for (const [index, clip] of track.entries()) {
        const start = clip.element.attrs.find((item) => item.name === "data-start");
        if (start) start.value = String(clip.placed);
        const length = clip.element.attrs.find((item) => item.name === "data-duration");
        if (!length || !(clip.end > clip.start)) continue;
        const next = track[index + 1];
        const adjacent = next && Math.abs(clip.end - next.start) < 0.001;
        const end = adjacent
          ? next.placed
          : Math.abs(clip.end - authoredDuration) < 0.001
            ? duration
            : Math.min(duration, clip.placed + (clip.end - clip.start) * scale);
        if (adjacent && end <= clip.placed)
          throw new Error("Фразы соседних клипов на одной дорожке должны идти по порядку.");
        length.value = String(Math.max(0.001, end - clip.placed));
      }
    }
  }

  visit(root);
}

export type CanvasChange = {
  text?: string;
  color?: string;
  fontSize?: number;
  offset?: { x: number; y: number };
  size?: { width: number; height: number };
};

export function editCanvasSource(
  html: string,
  target: { id?: string; hfId?: string },
  change: CanvasChange,
) {
  const source = stampHfIdsInPlace(html);
  const document = parseDocument(source, { sourceCodeLocationInfo: true });
  const element = find(document, (node) =>
    target.hfId
      ? attribute(node, "data-hf-id") === target.hfId
      : attribute(node, "id") === target.id,
  );
  const location = element?.sourceCodeLocation;
  if (!element || !location?.startTag || ["script", "style", "template"].includes(element.tagName))
    return undefined;

  function escapeText(value: string) {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  let updated = source;
  if (change.text !== undefined) {
    if (!location.endTag || element.childNodes.some((node) => node.nodeName !== "#text"))
      throw new Error("Этот элемент содержит вложенные элементы. Можно изменить его оформление.");
    updated =
      updated.slice(0, location.startTag.endOffset) +
      escapeText(change.text) +
      updated.slice(location.endTag.startOffset);
  }
  const priorTranslate = /(?:^|;)\s*translate:\s*([-\d.]+)px\s+([-\d.]+)px\s*(?=;|$)/g;
  const prior = [...(attribute(element, "style") ?? "").matchAll(priorTranslate)].at(-1);
  const declarations = [
    change.offset &&
      `translate: ${change.offset.x + Number(prior?.[1] ?? 0)}px ${change.offset.y + Number(prior?.[2] ?? 0)}px`,
    change.size &&
      `box-sizing: border-box; width: ${change.size.width}px; height: ${change.size.height}px`,
    change.color && `color: ${change.color}`,
    change.fontSize !== undefined && `font-size: ${change.fontSize}px`,
  ].filter(Boolean);
  if (declarations.length) {
    const previous = attribute(element, "style")?.trim();
    const style = [previous?.replace(/;$/, ""), ...declarations].filter(Boolean).join("; ");
    const attr = location.attrs?.style;
    const start =
      attr?.startOffset ??
      location.startTag.endOffset - (source[location.startTag.endOffset - 2] === "/" ? 2 : 1);
    const end = attr?.endOffset ?? start;
    updated =
      updated.slice(0, start) +
      `${attr ? "" : " "}style="${escapeText(style).replace(/"/g, "&quot;")}"` +
      updated.slice(end);
  }
  return updated;
}
