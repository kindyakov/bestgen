import { stampHfIdsInPlace } from "@hyperframes/parsers";
import { parse } from "parse5";
import { attribute, find, htmlElements, type Element } from "./html-source";
import { seconds, relativeStart, checkInterval } from "./scene-timing";
import { legacySceneGroups } from "./legacy-scene-groups";

export type Clip = {
  id: string;
  type: string;
  name: string;
  startTime: number;
  duration: number;
  zIndex: number;
};
type TimedChild = { element: Element; id?: string; clock?: Element };
type Layer = Clip & { element: Element; children: TimedChild[]; groupKey?: string };
// Rich captions and HTML landmarks may be timeline clips without owning a scene.
export function isSceneBoundary(element: Element) {
  return (
    attribute(element, "data-bestgen-scene") !== undefined ||
    (element.tagName === "section" && !!attribute(element, "class")?.split(/\s+/).includes("scene"))
  );
}

// Recognize only a complete, unambiguous legacy sequence before any markers are added.
export function legacySections(root: Element) {
  const result = new Set<Element>();
  for (const node of htmlElements(root)) {
    if (isSceneBoundary(node) || attribute(node, "data-bestgen-group") !== undefined)
      return new Set<Element>();
    if (
      node.parentNode === root &&
      node.tagName === "section" &&
      attribute(node, "class")?.split(/\s+/).includes("clip") &&
      attribute(node, "data-type") === undefined
    )
      result.add(node);
  }
  let end = 0;
  let track: string | undefined;
  for (const node of result) {
    const lane = attribute(node, "data-track-index") ?? "0";
    track ??= lane;
    const length = Number(attribute(node, "data-duration"));
    if (track !== lane || seconds(Number(attribute(node, "data-start"))) !== end || !(length > 0))
      return new Set<Element>();
    end = seconds(end + length);
  }
  return end === seconds(Number(attribute(root, "data-duration"))) ? result : new Set<Element>();
}

// A manual move uses the composition clock. Hosts of nested compositions move,
// but times inside those compositions stay local.
export function moveSceneChildren(
  element: Element,
  from: number,
  to: number,
  explicit: ReadonlySet<string> = new Set(),
) {
  const changes: { start: number; end: number; text: string }[] = [];
  function visit(parent: Element) {
    if (attribute(parent, "data-composition-id") !== undefined) return;
    for (const node of parent.childNodes) {
      if (!("attrs" in node)) continue;
      if (explicit.has(attribute(node, "data-hf-id") ?? "")) continue;
      const span = node.sourceCodeLocation?.attrs?.["data-start"];
      if (span) {
        const start = relativeStart(Number(attribute(node, "data-start")), from, to);
        if (!Number.isFinite(start) || start < 0)
          throw new Error("Проверьте начало вложенного клипа.");
        changes.push({
          start: span.startOffset,
          end: span.endOffset,
          text: `data-start="${start}"`,
        });
      }
      visit(node);
    }
  }
  visit(element);
  return changes;
}

// Map the parser's synthetic IDs back to original source ranges without serializing the page.
function layers(html: string, root: Element, clips: Clip[]) {
  const tagged = find(parse(stampHfIdsInPlace(html)), (e) => !!attribute(e, "data-composition-id"));
  if (!tagged) throw new Error("Не найдена композиция.");
  const elements = Array.from(htmlElements(root));
  const byId = new Map(clips.map((clip) => [clip.id, clip]));
  const result: Layer[] = [];
  const legacy = legacySceneGroups(html, root);
  const sections = legacySections(root);
  const owners = new Map<Element, { layer: Layer; clock?: Element }>();
  let index = 0;
  for (const node of htmlElements(tagged)) {
    const element = elements[index++];
    if (!element || element.tagName !== node.tagName)
      throw new Error("Не удалось сопоставить элементы композиции.");
    const id = attribute(node, "data-hf-id");
    const parent = element.parentNode;
    const owner = parent && "attrs" in parent ? owners.get(parent) : undefined;
    if (owner) {
      if (attribute(element, "data-start") !== undefined)
        owner.layer.children.push({ element, id, clock: owner.clock });
      // A nested composition's descendants have their own clock.
      owners.set(
        element,
        attribute(element, "data-composition-id") === undefined
          ? owner
          : { ...owner, clock: element },
      );
      continue;
    }
    const clip = id && byId.get(id);
    const groupKey = attribute(element, "data-bestgen-group")?.trim() || legacy.get(element);
    if (!clip || (!groupKey && !sections.has(element) && !isSceneBoundary(element))) continue;
    const layer: Layer = { ...clip, element, children: [], groupKey };
    owners.set(element, {
      layer,
      clock: attribute(element, "data-composition-id") !== undefined ? element : undefined,
    });
    result.push(layer);
  }
  return result;
}

export function sceneModel(
  html: string,
  clips: Clip[],
  root = find(
    parse(html, { sourceCodeLocationInfo: true }),
    (e) => !!attribute(e, "data-composition-id"),
  ),
) {
  if (!root) throw new Error("Не найден корень композиции.");
  const duration = Number(attribute(root, "data-duration"));
  const visual = layers(html, root, clips);
  const ids = new Set(visual.map((c) => c.id));
  if (ids.size !== visual.length) throw new Error("Идентификаторы клипов должны быть уникальными.");
  // Only an explicit key can join siblings. A standalone scene owns its DOM subtree.
  const groups = new Map<string, Layer[]>();
  for (const layer of visual) {
    const key = layer.groupKey ? "group:" + layer.groupKey : "scene:" + layer.id;
    const group = groups.get(key) ?? [];
    group.push(layer);
    groups.set(key, group);
  }
  const shots = [...groups.values()]
    .map((group) => {
      const first = group[0]!;
      const primary = group.find((c) => c.type === "scene") ?? first;
      const anchors = group.filter(
        (c) =>
          attribute(c.element, "data-bestgen-scene-start") !== undefined ||
          attribute(c.element, "data-bestgen-scene-duration") !== undefined,
      );
      if (anchors.length > 1) throw new Error("У группы несколько границ сцены.");
      const anchor = (anchors[0] ?? first).element;
      const poster = first.groupKey === "poster" && groups.size === 1;
      const startTime = anchors.length
        ? Number(attribute(anchor, "data-bestgen-scene-start"))
        : poster
          ? 0
          : Math.min(...group.map((c) => c.startTime));
      const length = anchors.length
        ? Number(attribute(anchor, "data-bestgen-scene-duration"))
        : poster
          ? duration
          : seconds(Math.max(...group.map((c) => c.startTime + c.duration)) - startTime);
      checkInterval(startTime, length);
      return {
        id: first.groupKey ? "group:" + first.groupKey : primary.id,
        name: primary.name,
        startTime,
        duration: length,
        layers: group.map((c) => c.id),
        anchor,
        group,
      };
    })
    .sort((a, b) => a.startTime - b.startTime);
  const scenes = shots.map(({ group, anchor, ...scene }) => ({
    ...scene,
    line: anchor.sourceCodeLocation?.startLine,
    clips: group.flatMap((layer) => [
      {
        id: layer.id,
        offset: seconds(layer.startTime - scene.startTime),
        duration: layer.duration,
      },
      ...layer.children.map((child) => ({
        id: child.id,
        offset: seconds(
          Number(attribute(child.element, "data-start")) - (child.clock ? 0 : scene.startTime),
        ),
        duration: Number(attribute(child.element, "data-duration") ?? 0),
        clock: child.clock && attribute(child.clock, "data-composition-id"),
      })),
    ]),
  }));
  return { root, shots, scenes, duration };
}

export function validateSceneLayout(model: ReturnType<typeof sceneModel>, sequence = true) {
  checkInterval(0, model.duration);
  let end = 0;
  for (const shot of model.shots) {
    if (sequence && shot.startTime < end - 0.000001)
      throw new Error("Сцены пересекаются. Уточните их границы в HTML.");
    end = seconds(shot.startTime + shot.duration);
    if (end > seconds(model.duration)) throw new Error("Сцена выходит за границы ролика.");
    for (const layer of shot.group) {
      checkInterval(layer.startTime, layer.duration);
      if (
        seconds(layer.startTime) < seconds(shot.startTime) ||
        seconds(layer.startTime + layer.duration) > end
      )
        throw new Error(`Клип «${layer.name}» выходит за границы сцены.`);
      for (const child of layer.children) {
        const start = Number(attribute(child.element, "data-start"));
        const length = Number(attribute(child.element, "data-duration") ?? 0);
        const from = child.clock ? 0 : layer.startTime;
        const until = child.clock
          ? Number(attribute(child.clock, "data-duration"))
          : seconds(from + layer.duration);
        if (
          !Number.isFinite(until) ||
          !Number.isFinite(start + length) ||
          length < 0 ||
          start < from ||
          start >= until ||
          seconds(start + length) > seconds(until)
        )
          throw new Error(
            `Вложенный клип «${attribute(child.element, "id") ?? child.id}» выходит за границы родителя.`,
          );
      }
    }
  }
}
