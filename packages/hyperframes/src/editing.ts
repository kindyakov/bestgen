import {
  parseHtml as parse,
  extractCompositionMetadata as metadata,
  type TimelineElement,
} from "@hyperframes/core";
import {
  compositionRootSize,
  readMediaOffsetSeconds,
  readPlaybackRate,
  stampHfIdsInPlace,
} from "@hyperframes/parsers";
import { DOMParser as SourceParser } from "linkedom";
import { parse as parseDocument, parseFragment, serialize } from "parse5";

import { applyHtmlChanges, attribute, find, htmlElements, type Element } from "./html-source";
import { hasLessonPlayer, disabledInLesson, lessonEvent } from "./lesson-events";
export { lessonClock } from "./lesson-clock";
export { compileLessonMedia } from "./lesson-media";
export { hasLessonPlayer, lessonContract } from "./lesson-events";
import { sceneSequence } from "./scene-sequence";
import { legacySections, moveSceneChildren, sceneModel } from "./scene-model";
import {
  type Clock,
  isFullSpan,
  layerTiming,
  relativeStart,
  sceneClock,
  seconds,
} from "./scene-timing";
export { maxTimelineSeconds } from "./scene-timing";

export function editableScenes(html: string) {
  return sceneSequence(html, parseEditableTimeline(html).elements);
}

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

export function compositionSize(html: string) {
  const document = new SourceParser().parseFromString(html, "text/html");
  return compositionRootSize(document.querySelector("[data-composition-id]"));
}

export function updateCompositionFrame(
  html: string,
  frame: { format: "9:16" | "16:9"; width: number; height: number },
) {
  const root = find(parseDocument(html, { sourceCodeLocationInfo: true }), (element) =>
    Boolean(attribute(element, "data-composition-id")),
  );
  const location = root?.sourceCodeLocation;
  if (!location?.startTag) throw new Error("Не найден корневой элемент композиции.");
  const endOfTag =
    location.startTag.endOffset - (html[location.startTag.endOffset - 2] === "/" ? 2 : 1);
  return applyHtmlChanges(
    html,
    Object.entries({
      "data-format": frame.format,
      "data-width": frame.width,
      "data-height": frame.height,
    }).map(([name, value]) => {
      const span = location.attrs?.[name];
      return {
        start: span?.startOffset ?? endOfTag,
        end: span?.endOffset ?? endOfTag,
        text: `${span ? "" : " "}${name}="${value}"`,
      };
    }),
  );
}

export function insertHtmlBeforeClosing(html: string, tag: "body" | "html", markup: string) {
  const document = parseDocument(html, { sourceCodeLocationInfo: true });
  const closingOffset = (name: string) =>
    find(document, (element) => element.tagName === name)?.sourceCodeLocation?.endTag?.startOffset;
  const offset = closingOffset(tag) ?? closingOffset("html") ?? html.length;
  return html.slice(0, offset) + markup + html.slice(offset);
}

type SceneClip = Pick<TimelineElement, "id" | "name" | "startTime" | "duration" | "zIndex"> & {
  type: "scene";
};

export function parseEditableTimeline(html: string) {
  const lesson = hasLessonPlayer(html);
  const source = stampHfIdsInPlace(html);
  const document = parseDocument(source);
  const authored = new Map<string, Element>();
  const scenes = new Set<string>();
  let normalized = false;
  for (const element of htmlElements(document)) {
    const id = attribute(element, "data-hf-id");
    if (!id || attribute(element, "data-start") === undefined) continue;
    authored.set(id, element);
    if (attribute(element, "data-composition-id") !== undefined) continue;
    const semanticClip =
      ["section", "header", "footer", "article", "aside"].includes(element.tagName) &&
      attribute(element, "class")?.split(/\s+/).includes("clip");
    const type = attribute(element, "data-type");
    const sceneName = attribute(element, "data-bestgen-scene");
    if (sceneName === undefined && (!semanticClip || type !== undefined)) continue;
    scenes.add(id);
    if (type === undefined) {
      // The upstream parser needs a recognized type to resolve timing for semantic HTML nodes.
      element.attrs.push({ name: "data-type", value: "text" });
      normalized = true;
    }
  }
  const timeline = parseHtml(normalized ? serialize(document) : source);
  // The upstream parser can omit inline composition hosts and typed scene elements.
  const parsedIds = new Set(timeline.elements.map((clip) => clip.id));
  const root = find(document, (e) => attribute(e, "data-composition-id") !== undefined);
  const explicit: SceneClip[] = [];
  for (const [id, element] of authored) {
    if (element === root || parsedIds.has(id)) continue;
    const name =
      attribute(element, "data-bestgen-scene") ?? attribute(element, "data-bestgen-group");
    if (name === undefined) continue;
    const startTime = clipStart(element);
    const duration = Number(attribute(element, "data-duration"));
    const zIndex = Number(attribute(element, "data-track-index") ?? 0);
    if (
      startTime !== undefined &&
      Number.isFinite(duration) &&
      duration > 0 &&
      Number.isInteger(zIndex)
    )
      explicit.push({
        ...(attribute(element, "data-hidden") !== undefined ? { hidden: true } : {}),
        id,
        type: "scene",
        name: name.trim() || attribute(element, "id") || id,
        startTime,
        duration,
        zIndex,
      });
  }
  return {
    ...timeline,
    elements: timeline.elements
      .filter((clip) => {
        const node = authored.get(clip.id);
        return !lesson || !node || !lessonEvent(node);
      })
      .map(
        (
          clip,
        ): (TimelineElement | SceneClip) & {
          playbackStart?: number;
          playbackRate?: number;
          hidden?: boolean;
        } => {
          const element = authored.get(clip.id);
          if (!element) return clip;
          const visibility =
            attribute(element, "data-hidden") !== undefined ? { hidden: true } : {};
          if (clip.type === "text") {
            const text = editableTextElement(element);
            if (scenes.has(clip.id) || !text) {
              const { id, startTime, duration, zIndex } = clip;
              const name = attribute(element, "data-bestgen-scene")?.trim() || clip.name;
              return { id, type: "scene", name, startTime, duration, zIndex, ...visibility };
            }
            const content = text.childNodes
              .map((node) => ("value" in node ? node.value : ""))
              .join("");
            return { ...clip, content, ...visibility };
          }
          if (clip.type !== "audio" && clip.type !== "video") return { ...clip, ...visibility };
          const readAttribute = (name: string) => attribute(element, name) ?? null;
          return {
            ...clip,
            ...visibility,
            playbackStart: readMediaOffsetSeconds(readAttribute),
            playbackRate: readPlaybackRate(readAttribute),
          };
        },
      )
      .concat(explicit),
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
    hidden?: boolean;
  },
  explicitMoves: ReadonlySet<string> = new Set(),
) {
  const source = stampHfIdsInPlace(html);
  const document = parseDocument(source, { sourceCodeLocationInfo: true });
  const target = find(
    document,
    (element) => attribute(element, "data-hf-id") === id || attribute(element, "id") === id,
  );
  const location = target?.sourceCodeLocation;
  if (!target || !location?.startTag) throw new Error("Не найден исходный HTML элемента.");
  const replacements: { start: number; end: number; text: string }[] = [];
  const start = clipStart(target);
  if (start !== undefined && updates.startTime !== undefined && start !== updates.startTime) {
    replacements.push(...moveSceneChildren(target, start, updates.startTime, explicitMoves));
  }
  const endOfTag =
    location.startTag.endOffset - (source[location.startTag.endOffset - 2] === "/" ? 2 : 1);
  const timingChanged =
    (updates.startTime !== undefined && updates.startTime !== clipStart(target)) ||
    (updates.duration !== undefined &&
      updates.duration !== Number(attribute(target, "data-duration")));
  if (timingChanged) {
    const root = find(document, (e) => !!attribute(e, "data-composition-id"));
    if (root)
      for (const node of legacySections(root)) {
        const at = node.sourceCodeLocation!.startTag!.endOffset - 1;
        replacements.push({ start: at, end: at, text: ' data-bestgen-scene=""' });
      }
  }
  if (timingChanged && !pinnedPosition(target)) {
    replacements.push({ start: endOfTag, end: endOfTag, text: " data-bestgen-pinned" });
  }
  const hiddenAttribute = location.attrs?.["data-hidden"];
  if (updates.hidden === true && !hiddenAttribute) {
    replacements.push({ start: endOfTag, end: endOfTag, text: " data-hidden" });
  } else if (updates.hidden === false && hiddenAttribute) {
    replacements.push({
      start: hiddenAttribute.startOffset - Number(source[hiddenAttribute.startOffset - 1] === " "),
      end: hiddenAttribute.endOffset,
      text: "",
    });
  }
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
    replacements.push({
      start: span?.startOffset ?? endOfTag,
      end: span?.endOffset ?? endOfTag,
      text: `${span ? "" : " "}${name}="${value}"`,
    });
  }
  const textLocation =
    updates.content === undefined ? undefined : editableTextElement(target)?.sourceCodeLocation;
  if (updates.content !== undefined && textLocation?.startTag && textLocation.endTag) {
    const escaped = updates.content
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    replacements.push({
      start: textLocation.startTag.endOffset,
      end: textLocation.endTag.startOffset,
      text: escaped,
    });
  }
  return applyHtmlChanges(source, replacements);
}

function editableTextElement(element: Element): Element | undefined {
  if (element.childNodes.every((node) => node.nodeName === "#text")) return element;
  const isCaption = element.tagName === "p" || attribute(element, "data-type") === "text";
  const children = element.childNodes.filter((node) =>
    isCaption ? "attrs" in node : !("value" in node && !node.value.trim()),
  );
  const wrapper = children.length === 1 ? children[0] : undefined;
  if (
    wrapper &&
    "attrs" in wrapper &&
    ["span", "p", "strong", "em", "b", "i", "small"].includes(wrapper.tagName) &&
    wrapper.childNodes.every((node) => node.nodeName === "#text")
  ) {
    return wrapper;
  }
}

export function narrationCues(source: string) {
  return [...new Set(narrationCueEvents(source).map(({ phrase }) => phrase))];
}

export function narrationCueEvents(source: string) {
  const lesson = hasLessonPlayer(source);
  const root = find(parseDocument(source, { sourceCodeLocationInfo: true }), (element) =>
    Boolean(attribute(element, "data-composition-id")),
  );
  if (!root) throw new Error("Композиция HyperFrames не найдена.");
  const events: { phrase: string; event: string }[] = [];
  function collect(element: Element) {
    if (lesson && lessonEvent(element) && disabledInLesson(element)) return;
    const phrase = attribute(element, "data-bestgen-cue")?.trim();
    if (phrase && !pinnedPosition(element)) {
      const event = clipName(element);
      if (clipStart(element) === undefined && !(lesson && lessonEvent(element))) {
        throw new Error(`Для события «${event}» с фразой «${phrase}» укажите числовой data-start.`);
      }
      events.push({ phrase, event });
    }
    if (!attribute(element, "data-composition-id")) {
      for (const child of element.childNodes) if ("attrs" in child) collect(child);
    }
  }
  for (const child of root.childNodes) if ("attrs" in child) collect(child);
  return events;
}

export function narrationMedia(source: string) {
  return narrationTrack(source)?.media;
}

export function narrationTrack(source: string) {
  const element = find(
    parseDocument(source),
    (node) => node.tagName === "audio" && attribute(node, "id") === "bestgen-narration",
  );
  if (!element) return undefined;
  const timing = attribute(element, "data-bestgen-timing");
  return {
    media: attribute(element, "src"),
    duration: Number(attribute(element, "data-duration")),
    recording: attribute(element, "data-bestgen-recording"),
    ...(timing && { timing }),
  };
}

type CaptionWord = { word: string; start: number; end: number };
export function withLessonWords(html: string, tracks: ReadonlyMap<string, readonly CaptionWord[]>) {
  if ((!tracks.size && !html.includes("data-bestgen-words=")) || !hasLessonPlayer(html))
    return html;
  const changes: Parameters<typeof applyHtmlChanges>[1] = [];
  for (const node of htmlElements(parseDocument(html, { sourceCodeLocationInfo: true }))) {
    if (node.tagName !== "audio") continue;
    const file = attribute(node, "src")?.replace(/^\.\//, "");
    const location = node.sourceCodeLocation;
    if (!file || !location?.startTag) continue;
    const words = tracks.get(file);
    const old = location.attrs?.["data-bestgen-words"];
    const key = attribute(node, "data-bestgen-levels")?.split("|")[0];
    if (!words?.length && (!old || !key || key === file)) continue;
    const at = location.startTag.endOffset - 1;
    const json = JSON.stringify(words?.map((w) => [w.start, w.end, w.word]) ?? [])
      .replaceAll("&", "&amp;")
      .replaceAll('"', "&quot;")
      .replaceAll("<", "&lt;");
    changes.push({
      start: old?.startOffset ?? at,
      end: old?.endOffset ?? at,
      text: words?.length ? (old ? "" : " ") + 'data-bestgen-words="' + json + '"' : "",
    });
  }
  return applyHtmlChanges(html, changes);
}

// Patch only audio start tags so agent-authored HTML and scene IDs survive unchanged.
export async function withMascotLevels(
  html: string,
  read: (file: string) => Promise<string | undefined>,
) {
  if (!hasLessonPlayer(html)) return html;
  const changes: Parameters<typeof applyHtmlChanges>[1] = [];
  const cache = new Map<string, string | undefined>();
  for (const node of htmlElements(parseDocument(html, { sourceCodeLocationInfo: true }))) {
    if (
      node.tagName !== "audio" ||
      disabledInLesson(node) ||
      Number(attribute(node, "data-volume") ?? 1) === 0
    )
      continue;
    const file = attribute(node, "src")?.replace(/^\.\//, "");
    const location = node.sourceCodeLocation;
    if (!file || !location?.startTag) continue;
    const old = location.attrs?.["data-bestgen-levels"];
    if (old && attribute(node, "data-bestgen-levels")?.startsWith(file + "|")) continue;
    if (!cache.has(file)) cache.set(file, await read(file));
    const levels = cache.get(file);
    if (!levels && !old) continue;
    const at = location.startTag.endOffset - 1;
    changes.push({
      start: old?.startOffset ?? at,
      end: old?.endOffset ?? at,
      text: levels ? (old ? "" : " ") + 'data-bestgen-levels="' + file + "|" + levels + '"' : "",
    });
  }
  return applyHtmlChanges(html, changes);
}

export function withNarration(
  source: string,
  media: string,
  duration: number,
  timing?: {
    cueStarts?: ReadonlyMap<string, number>;
    file?: string;
    words?: readonly { word: string; start: number; end: number }[];
  },
  recording?: string,
) {
  const document = parseDocument(source, { sourceCodeLocationInfo: true });
  const root = find(document, (element) => Boolean(attribute(element, "data-composition-id")));
  if (!root) throw new Error("Композиция HyperFrames не найдена.");
  const previous = find(
    root,
    (element) => element.tagName === "audio" && attribute(element, "id") === "bestgen-narration",
  );
  const { shots } = sceneModel(source, parseEditableTimeline(source).elements, root);
  // Generated IDs depend on authored timing. Keep motion targets stable across narration edits.
  for (const shot of shots) {
    for (const layer of shot.group) {
      for (const { element, id } of [layer, ...layer.children]) {
        if (id && !attribute(element, "data-hf-id"))
          element.attrs.push({ name: "data-hf-id", value: id });
      }
    }
  }
  if (previous?.parentNode)
    previous.parentNode.childNodes = previous.parentNode.childNodes.filter(
      (node) => node !== previous,
    );
  const durationAttribute = root.attrs.find((entry) => entry.name === "data-duration");
  for (const node of legacySections(root))
    node.attrs.push({ name: "data-bestgen-scene", value: "" });
  retimeMeasuredClips(
    root,
    shots,
    Number(durationAttribute?.value),
    duration,
    timing?.cueStarts,
    Boolean(previous),
    hasLessonPlayer(source),
  );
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
  if (timing?.words?.length && hasLessonPlayer(source))
    audio.attrs.push({
      name: "data-bestgen-words",
      value: JSON.stringify(timing.words.map((w) => [w.start, w.end, w.word])),
    });
  if (timing?.file) audio.attrs.push({ name: "data-bestgen-timing", value: timing.file });
  if (recording) audio.attrs.push({ name: "data-bestgen-recording", value: recording });
  audio.parentNode = root;
  root.childNodes.push(audio);
  const updated = serialize(document);
  if (shots.length) {
    const sequence = editableScenes(updated);
    const ordered = shots.every((shot, index) => {
      const previous = shots[index - 1];
      return (
        !previous || seconds(previous.startTime + previous.duration) <= seconds(shot.startTime)
      );
    });
    sequence.validate(ordered);
    if (
      sequence.scenes.length !== shots.length ||
      (ordered && sequence.scenes.some((scene, index) => scene.id !== shots[index]!.id))
    )
      throw new Error("Проверьте порядок сцен после синхронизации с озвучкой.");
  }
  return updated;
}

function clipStart(element: Element) {
  const value = attribute(element, "data-start");
  if (value?.trim() && Number.isFinite(Number(value)) && Number(value) >= 0) return Number(value);
}

function pinnedPosition(element: Element) {
  return attribute(element, "data-bestgen-pinned") !== undefined;
}

function clipName(element: Element) {
  const name = attribute(element, "id") || attribute(element, "data-bestgen-scene");
  if (name) return name;
  const line = element.sourceCodeLocation?.startLine;
  return line ? `${element.tagName}, строка ${line}` : element.tagName;
}

function timedEvent(element: Element) {
  const phrase = attribute(element, "data-bestgen-cue")?.trim();
  return `событие «${clipName(element)}»${phrase ? ` с фразой «${phrase}»` : ""}`;
}

const TIMING_EPSILON = 0.001;

function retimeMeasuredClips(
  root: Element,
  shots: ReturnType<typeof sceneModel>["shots"],
  authoredDuration: number,
  duration: number,
  cues: ReadonlyMap<string, number> | undefined,
  replacing: boolean,
  lesson: boolean,
) {
  const scale = !replacing && authoredDuration > 0 ? duration / authoredDuration : 1;

  const global = { start: 0, placed: 0, end: authoredDuration, until: duration };

  // Resolve scene cuts before tracks. A cue on a partial layer or a sibling never owns a cut.
  const starts = shots.map((shot) => {
    const layer = shot.group[0]!;
    if (shot.group.length === 1 && isFullSpan(layer, shot)) {
      if (pinnedPosition(layer.element)) return shot.startTime;
      const phrase = attribute(layer.element, "data-bestgen-cue")?.trim();
      if (phrase && cues?.has(phrase)) return cues.get(phrase)!;
    }
    return seconds(shot.startTime * scale);
  });
  const owned = new Map<Element, ReturnType<typeof layerTiming>>();
  for (const [index, shot] of shots.entries()) {
    const placed = starts[index]!;
    const end = seconds(shot.startTime + shot.duration);
    const next = shots[index + 1];
    const until =
      next && seconds(next.startTime) === end
        ? starts[index + 1]!
        : end === seconds(authoredDuration)
          ? duration
          : seconds(placed + shot.duration * scale);
    const length = seconds(until - placed);
    const clock = sceneClock(shot, placed, length);
    for (const layer of shot.group) {
      owned.set(layer.element, layerTiming(layer, clock, scale));
      if (layer.groupKey && !attribute(layer.element, "data-bestgen-group"))
        layer.element.attrs.push({ name: "data-bestgen-group", value: layer.groupKey });
    }
    if (!shot.group[0]!.groupKey) continue;
    for (const [name, value] of [
      ["data-bestgen-scene-start", placed],
      ["data-bestgen-scene-duration", length],
    ] as const) {
      const attr = shot.anchor.attrs.find((a) => a.name === name);
      if (attr) attr.value = String(value);
      else shot.anchor.attrs.push({ name, value: String(value) });
    }
  }
  function visit(parent: Element, clock: Clock, inside = false) {
    const children = new Map<Element, Clock>();
    const tracks = new Map<
      string,
      { element: Element; start: number; end: number; placed: number; pinned: boolean }[]
    >();
    for (const element of parent.childNodes) {
      if (!("attrs" in element)) continue;
      // Lesson actions and reactions are independent overlays. Their duration is authored in seconds.
      if (lesson && lessonEvent(element)) {
        if (pinnedPosition(element)) continue;
        const phrase = attribute(element, "data-bestgen-cue")?.trim();
        const start = element.attrs.find((a) => a.name === "data-start");
        if (phrase && (!cues || disabledInLesson(element))) {
          // Imported recordings may have no word timings. Never replay a stale phrase.
          if (start) element.attrs.splice(element.attrs.indexOf(start), 1);
          continue;
        }
        if (phrase && cues) {
          const measured = cues.get(phrase);
          if (
            measured === undefined ||
            !Number.isFinite(measured) ||
            measured < 0 ||
            measured >= duration
          )
            throw new Error(`Не найдена метка времени: ${timedEvent(element)}.`);
          if (start) start.value = String(measured);
          else element.attrs.push({ name: "data-start", value: String(measured) });
        } else if (inside && start) {
          start.value = String(
            relativeStart(Number(start.value), clock.start, clock.placed, scale),
          );
        }
        continue;
      }
      const pinned = pinnedPosition(element);
      const start = cues || pinned || inside || owned.has(element) ? clipStart(element) : undefined;
      if (start !== undefined) {
        const phrase = pinned ? undefined : attribute(element, "data-bestgen-cue")?.trim();
        const measured = phrase ? cues?.get(phrase) : undefined;
        if (cues && phrase && measured === undefined) {
          throw new Error(`Не найдена метка времени: ${timedEvent(element)}.`);
        }
        const placed = pinned
          ? start
          : (measured ??
            owned.get(element)?.startTime ??
            relativeStart(start, clock.start, clock.placed, scale));
        if (!Number.isFinite(placed) || placed < 0 || placed >= duration) {
          throw new Error(`За пределами длительности ролика: ${timedEvent(element)}.`);
        }
        const track = attribute(element, "data-track-index") ?? "0";
        const length = Number(attribute(element, "data-duration"));
        const clips = tracks.get(track) ?? [];
        clips.push({ element, start, end: start + length, placed, pinned });
        tracks.set(track, clips);
      }
    }

    for (const track of tracks.values()) {
      track.sort((left, right) => left.start - right.start);
      for (const [index, clip] of track.entries()) {
        const length = clip.element.attrs.find((item) => item.name === "data-duration");
        if (!clip.pinned && clip.placed !== clip.start) {
          const start = clip.element.attrs.find((item) => item.name === "data-start");
          if (start) start.value = String(clip.placed);
        }
        if (!length || !(clip.end > clip.start)) continue;
        const next = track[index + 1];
        const adjacent = next && Math.abs(clip.end - next.start) < TIMING_EPSILON;
        let end = clip.end;
        if (!clip.pinned) {
          const layer = owned.get(clip.element);
          if (layer && layer.startTime === clip.placed) {
            end = seconds(layer.startTime + layer.duration);
          } else if (adjacent) {
            end = next.placed;
            if (end <= clip.placed) {
              throw new Error(
                `Конфликт соседних клипов: ${timedEvent(clip.element)} и ${timedEvent(next.element)}.`,
              );
            }
          } else if (Math.abs(clip.end - clock.end) < TIMING_EPSILON) {
            end = clock.until;
          } else {
            end = seconds(clip.placed + Number(length.value) * scale);
            if (!replacing && !inside) end = Math.min(duration, end);
          }
        }
        if (end > duration + TIMING_EPSILON || end <= clip.placed) {
          throw new Error(`За пределами длительности ролика: ${timedEvent(clip.element)}.`);
        }
        const conflicting = track.find(
          (other, otherIndex) =>
            otherIndex > index &&
            clip.end <= other.start + TIMING_EPSILON &&
            end > other.placed + TIMING_EPSILON,
        );
        if (conflicting) {
          throw new Error(
            `Конфликт на одной дорожке: ${timedEvent(clip.element)} и ${timedEvent(conflicting.element)}.`,
          );
        }
        if (end !== clip.end || clip.placed !== clip.start)
          length.value = String(seconds(end - clip.placed));
        children.set(clip.element, {
          start: clip.start,
          placed: clip.placed,
          end: clip.end,
          until: end,
        });
      }
    }
    // A child's offset uses the resolved parent position. Subcompositions run on local time.
    for (const element of parent.childNodes) {
      if (!("attrs" in element) || attribute(element, "data-composition-id") !== undefined)
        continue;
      visit(element, children.get(element) ?? clock, inside || owned.has(element));
    }
  }

  visit(root, global);
}

export type CanvasChange = {
  text?: string;
  color?: string;
  fontSize?: number;
  offset?: { x: number; y: number };
  size?: { width: number; height: number };
};

export function locateEditableScene(html: string, id: string) {
  const clip = parseEditableTimeline(html).elements.find((item) => item.id === id);
  if (clip?.type !== "scene") return undefined;
  const tagged = Array.from(htmlElements(parseDocument(stampHfIdsInPlace(html))));
  const matches = (element: Element) => attribute(element, "data-hf-id") === id;
  const index = tagged.findIndex(matches);
  if (index < 0 || index !== tagged.findLastIndex(matches)) return undefined;
  const element = Array.from(htmlElements(parseDocument(html, { sourceCodeLocationInfo: true })))[
    index
  ];
  const location = element?.sourceCodeLocation;
  if (!element || !location?.endTag) return undefined;
  return {
    name: clip.name,
    line: location.startLine,
    start: location.startOffset,
    end: location.endOffset,
    contentStart: location.startTag?.endOffset,
    contentEnd: location.endTag.startOffset,
    tag: element.tagName,
    id: attribute(element, "id"),
    hfId: attribute(element, "data-hf-id"),
  };
}

export function locateCompositionContent(html: string) {
  const root = find(parseDocument(html, { sourceCodeLocationInfo: true }), (element) =>
    Boolean(attribute(element, "data-composition-id")),
  );
  const location = root?.sourceCodeLocation;
  return location?.startTag && location.endTag
    ? { contentStart: location.startTag.endOffset, contentEnd: location.endTag.startOffset }
    : undefined;
}

export function isSceneOnlyEdit(
  before: string,
  after: string,
  scene: NonNullable<ReturnType<typeof locateEditableScene>>,
) {
  const suffix = before.slice(scene.end);
  if (!after.startsWith(before.slice(0, scene.start)) || !after.endsWith(suffix)) return false;
  const element = find(
    parseDocument(after, { sourceCodeLocationInfo: true }),
    (element) => element.sourceCodeLocation?.startOffset === scene.start,
  );
  return Boolean(
    element &&
    element.sourceCodeLocation?.endTag &&
    element.sourceCodeLocation.endOffset === after.length - suffix.length &&
    element.tagName === scene.tag &&
    attribute(element, "id") === scene.id &&
    attribute(element, "data-hf-id") === scene.hfId,
  );
}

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
