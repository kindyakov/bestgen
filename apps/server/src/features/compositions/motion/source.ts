import { createHash } from "node:crypto";
import {
  locateCompositionContent,
  locateEditableScene,
  parseEditableTimeline,
} from "@bestgen/hyperframes/editing";
import { installMotion } from "./runtime";
import { effectById } from "./catalog";
import { motionChange, type MotionChange } from "./types";

type Preset = Extract<MotionChange, { kind: "preset" }>;

export function readCompositionMotion(html: string) {
  return Array.from(html.matchAll(/<script data-bgm-source="([^"]*)" data-bgm-script=/g)).flatMap(
    ([, encoded]) => {
      try {
        const parsed = motionChange.safeParse(JSON.parse(decodeURIComponent(encoded!)));
        return parsed.success ? [parsed.data] : [];
      } catch {
        return [];
      }
    },
  );
}

type SceneClips = ReturnType<typeof parseEditableTimeline>["elements"];

function adjacent(clips: SceneClips, from: string, to: string) {
  const outgoing = clips.find((c) => c.type === "scene" && c.id === from);
  const incoming = clips.find((c) => c.type === "scene" && c.id === to);
  return (
    outgoing &&
    incoming &&
    outgoing.id !== incoming.id &&
    outgoing.zIndex === incoming.zIndex &&
    outgoing.duration > 0 &&
    Math.abs(outgoing.startTime + outgoing.duration - incoming.startTime) <= 0.001
  );
}

export function reconcileSceneTransitions(before: string, after: string) {
  const transitions = readCompositionMotion(after).filter((change) => change.kind === "transition");
  if (!transitions.length) return after;
  const previous = parseEditableTimeline(before).elements;
  const current = parseEditableTimeline(after).elements;
  for (const change of transitions) {
    if (
      adjacent(previous, change.from, change.scene) &&
      !adjacent(current, change.from, change.scene)
    )
      after = applyCompositionMotion(after, { ...change, effect: null });
  }
  return after;
}

export function applyCompositionMotion(html: string, change: MotionChange, templateRoot = false) {
  const scene = templateRoot
    ? locateCompositionContent(html)
    : locateEditableScene(html, change.scene);
  if (scene?.contentStart === undefined || scene.contentEnd === undefined)
    throw new Error("Сцена недоступна для анимации.");

  let outgoingAuthorId: string | undefined;
  if (change.kind === "transition" && change.effect !== null) {
    const clips = parseEditableTimeline(html).elements.filter((item) => item.type === "scene");
    const outgoing = clips.find(({ id }) => id === change.from);
    const incoming = clips.find(({ id }) => id === change.scene);
    if (!adjacent(clips, change.from, change.scene) || outgoing?.hidden || incoming?.hidden)
      throw new Error("Выберите две соседние сцены на одной дорожке без зазора.");
    outgoingAuthorId = locateEditableScene(html, change.from)?.id;
  }

  const token = createHash("sha256")
    .update(`${change.kind}:${change.scene}`)
    .digest("hex")
    .slice(0, 16);
  const marker = `<template data-bgm-${change.kind}="${token}"></template>`;
  const block = `\n${marker}\n<style data-bgm-style="${token}">[\\s\\S]*?</style>\n<script data-bgm-source="[^"]*" data-bgm-script="${token}">[\\s\\S]*?</script>\n`;
  const body = html.slice(scene.contentStart, scene.contentEnd).replace(new RegExp(block, "g"), "");
  const effect = change.effect === null ? undefined : effectById.get(change.effect);
  let inserted = "";
  if (effect) {
    const config = {
      ...change,
      duration: change.duration ?? effect.duration,
      easing: change.easing ?? "smooth",
    };
    const encoded = encodeURIComponent(JSON.stringify(config));
    const transitionLayer =
      change.kind === "transition"
        ? `[data-bgm-to="${token}"]{z-index:var(--bgm-z);}[data-bgm-from="${token}"],[data-bgm-to="${token}"]{pointer-events:none;}`
        : "";
    const args = JSON.stringify([config, token, outgoingAuthorId]).replaceAll("<", "\\u003c");
    const css = effect.css
      .replace(/\[data-bgm-(?:to|from)="TOKEN"\]/g, (selector) => selector + selector)
      .replaceAll("TOKEN", token);
    inserted = `\n${marker}\n<style data-bgm-style="${token}">${transitionLayer}${css}</style>\n<script data-bgm-source="${encoded}" data-bgm-script="${token}">(${installMotion.toString()})(...${args});</script>\n`;
  }
  return html.slice(0, scene.contentStart) + body + inserted + html.slice(scene.contentEnd);
}

export function applyTemplatePreset(html: string, effect: Preset["effect"]) {
  if (!effect) return html;
  const scenes = parseEditableTimeline(html).elements.filter((item) => item.type === "scene");
  if (!scenes.length)
    return applyCompositionMotion(html, { kind: "preset", scene: "template-root", effect }, true);
  return scenes.reduce(
    (source, { id }) => applyCompositionMotion(source, { kind: "preset", scene: id, effect }),
    html,
  );
}
