import { applyHtmlChanges, attribute, type Element } from "./html-source";
import {
  type Clip,
  isSceneBoundary,
  moveSceneChildren,
  sceneModel,
  validateSceneLayout,
} from "./scene-model";
import { isFullSpan, seconds, checkInterval, layerTiming, sceneClock } from "./scene-timing";
type Change =
  | { action: "add_scene"; duration: number; after?: string; name?: string }
  | { action: "remove_scene"; scene: string }
  | { action: "set_scene_duration"; scene: string; duration: number };

function escapeAttribute(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function blankLayout(anchor: Element, single: boolean) {
  // Sequential section templates use their own layout class inside a shared parent.
  const classes = attribute(anchor, "class")?.trim();
  if (
    single &&
    anchor.tagName === "section" &&
    classes &&
    classes !== "clip" &&
    classes.split(/\s+/).includes("clip")
  )
    return `class="${escapeAttribute(classes)}"`;
  return 'class="clip" style="position:absolute;inset:0;overflow:hidden"';
}

export function sceneSequence(html: string, clips: Clip[]) {
  const model = sceneModel(html, clips);
  const { root, shots, scenes, duration } = model;
  function edit(change: Change) {
    if (!root || !Number.isFinite(duration) || duration <= 0)
      throw new Error("Нужна числовая длительность композиции.");
    if ("duration" in change && (!Number.isFinite(change.duration) || change.duration < 0.001))
      throw new Error("Укажите положительную длительность в секундах.");
    const adding = change.action === "add_scene";
    const id = adding ? change.after : change.scene;
    const first = adding && id === "first";
    const target = first
      ? shots[0]
      : adding && (!id || id === "last")
        ? shots.at(-1)
        : shots.find((s) => s.id === id);
    if (!target) throw new Error("Сцена не найдена. Проверьте list_scenes.");
    if (change.action === "set_scene_duration" && target.duration === change.duration) return html;
    if (change.action === "remove_scene" && shots.length === 1)
      throw new Error("Нельзя удалить единственную сцену. Сначала добавьте новую.");
    if ("duration" in change) checkInterval(0, change.duration);
    const changes: Parameters<typeof applyHtmlChanges>[1] = [];
    function pin(element: Element, id?: string, group?: string) {
      const tag = element.sourceCodeLocation?.startTag;
      if (!tag) return;
      let text = "";
      if (id && !attribute(element, "data-hf-id")) text += ` data-hf-id="${escapeAttribute(id)}"`;
      if (group && !attribute(element, "data-bestgen-group"))
        text += ` data-bestgen-group="${escapeAttribute(group)}"`;
      if (!text) return;
      const at = tag.endOffset - (html[tag.endOffset - 2] === "/" ? 2 : 1);
      changes.push({ start: at, end: at, text });
    }
    function set(element: Element, name: string, value: number) {
      const span = element.sourceCodeLocation?.attrs?.[name];
      if (!span && name.startsWith("data-bestgen-scene-")) {
        const at = element.sourceCodeLocation!.startTag!.endOffset - 1;
        changes.push({ start: at, end: at, text: ` ${name}="${seconds(value)}"` });
        return;
      }
      if (!span || !Number.isFinite(value) || value < 0)
        throw new Error("Нужны явные числовые тайминги.");
      changes.push({
        start: span.startOffset,
        end: span.endOffset,
        text: `${name}="${seconds(value)}"`,
      });
    }
    const delta = seconds(
      (change.action === "remove_scene" ? 0 : change.duration) - (adding ? 0 : target.duration),
    );
    const boundary = first ? target.startTime : seconds(target.startTime + target.duration);
    const members = new Set(shots.flatMap((s) => s.layers));
    let end = 0;
    for (const shot of shots) {
      if (shot.startTime < end - 0.000001)
        throw new Error("Сцены пересекаются. Уточните их границы в HTML.");
      end = seconds(shot.startTime + shot.duration);

      const removing = shot === target && change.action === "remove_scene";
      const resizing = shot === target && change.action === "set_scene_duration";
      const length = resizing ? change.duration : shot.duration;
      const shift = shot.startTime >= boundary ? delta : 0;
      const nextStart = seconds(shot.startTime + shift);
      if (!removing) {
        checkInterval(nextStart, length);
        if (
          shot.group[0]!.groupKey &&
          (shot.group.length > 1 ||
            attribute(shot.anchor, "data-bestgen-scene-start") !== undefined ||
            !isFullSpan(shot.group[0]!, shot))
        ) {
          set(shot.anchor, "data-bestgen-scene-start", nextStart);
          set(shot.anchor, "data-bestgen-scene-duration", length);
        }
      }
      const clock = sceneClock(shot, nextStart, length);
      for (const layer of shot.group) {
        const { element, id: layerId, children, groupKey } = layer;
        const loc = element.sourceCodeLocation;
        if (
          !loc?.endTag ||
          Number(attribute(element, "data-start")) !== layer.startTime ||
          Number(attribute(element, "data-duration")) !== layer.duration
        )
          throw new Error("Нужны явные границы клипов и числовые тайминги.");
        for (const child of children) if (child.id) members.add(child.id);
        if (removing) {
          changes.push({ start: loc.startOffset, end: loc.endOffset, text: "" });
          continue;
        }
        pin(element, layerId, groupKey);
        if (!groupKey && !isSceneBoundary(element)) {
          const at = loc.startTag!.endOffset - 1;
          changes.push({ start: at, end: at, text: ' data-bestgen-scene=""' });
        }
        const offset = seconds(layer.startTime - shot.startTime);
        const { startTime: placed, duration: clipLength } = layerTiming(layer, clock);
        if (offset < 0 || seconds(offset + clipLength) > seconds(length))
          throw new Error(`Клип «${layer.name}» выходит за границы сцены. Измените его интервал.`);
        if (shift) {
          set(element, "data-start", placed);
          changes.push(...moveSceneChildren(element, layer.startTime, placed));
        }
        if (clipLength !== layer.duration) set(element, "data-duration", clipLength);
        for (const child of children) {
          pin(child.element, child.id);
          const start = Number(attribute(child.element, "data-start"));
          if (resizing && delta < 0) {
            const limit = child.clock
              ? child.clock === element
                ? clipLength
                : Number(attribute(child.clock, "data-duration"))
              : layer.startTime + clipLength;
            const childLength = Number(attribute(child.element, "data-duration") ?? 0);
            if (
              !Number.isFinite(start + childLength) ||
              !Number.isFinite(limit) ||
              start >= limit ||
              seconds(start + childLength) > seconds(limit)
            )
              throw new Error(
                `Сокращение обрежет вложенный клип «${attribute(child.element, "id") ?? child.id}». Сначала измените его тайминг.`,
              );
          }
        }
      }
    }
    if (adding) {
      const anchor = (first ? target.group[0] : target.group.at(-1))!.element;
      const loc = anchor.sourceCodeLocation!;
      const at = first ? loc.startOffset : loc.endOffset;
      const uid = crypto.randomUUID();
      const name = escapeAttribute(change.name ?? "Сцена " + (shots.length + 1));
      const layout = blankLayout(anchor, target.group.length === 1);
      const track = target.group.length === 1 ? target.group[0]!.zIndex : 0;
      const section = `<section id="scene-${uid}" data-hf-id="hf-scene-${uid}" ${layout} data-bestgen-scene="${name}" data-start="${boundary}" data-duration="${seconds(change.duration)}" data-track-index="${track}"></section>`;
      changes.push({ start: at, end: at, text: first ? section + "\n" : "\n" + section });
    }
    const total = seconds(duration + delta);
    checkInterval(0, total);
    if (total < seconds(end + delta)) throw new Error("Проверьте общую длительность композиции.");
    if (clips.some((c) => !members.has(c.id) && seconds(c.startTime + c.duration) > total))
      throw new Error("Сокращение обрежет другую дорожку. Сначала согласуйте её длительность.");
    if (delta) set(root, "data-duration", total);
    return applyHtmlChanges(html, changes);
  }
  return {
    scenes,
    duration,
    edit,
    validate: (sequence = true) => validateSceneLayout(model, sequence),
  };
}
