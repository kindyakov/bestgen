import { parse } from "parse5";
import { attribute, find, type Element } from "./html-source";

export const lessonContract = {
  states: [
    "idle",
    "speaking",
    "listening",
    "user-speaking",
    "connecting",
    "thinking",
    "searching",
    "hint",
    "happy",
    "sad",
    "error",
    "sleep",
    "peek",
  ],
  actions: [
    "chat",
    "voice",
    "send",
    "reply",
    "type",
    "mic",
    "subtitles",
    "pause",
    "resume",
    "check",
    "rule",
    "next",
    "back",
    "slide",
    "map",
    "settings",
    "transcript",
    "close",
    "finish",
    "exit",
    "ask",
    "replay",
    "play",
    "volume",
    "speed",
    "speaker",
    "skin",
    "timer",
    "input",
    "click",
    "tutor",
  ],
};

export function hasLessonPlayer(html: string) {
  return (
    html.includes("data-bestgen-mascot") &&
    !!find(
      parse(html),
      (e) => e.tagName === "script" && attribute(e, "data-bestgen-mascot") !== undefined,
    )
  );
}

export function disabledInLesson(element: Element) {
  for (let node: Element | undefined = element; node;) {
    if (attribute(node, "data-hidden") !== undefined) return true;
    const parent: Element["parentNode"] = node.parentNode;
    node = parent && "attrs" in parent ? parent : undefined;
  }
  return false;
}

export function lessonEvent(element: Element) {
  const state = attribute(element, "data-mascot-state");
  const action = attribute(element, "data-lesson-action");
  const caption = attribute(element, "data-lesson-caption");
  if (state === undefined && action === undefined && caption === undefined) return false;
  if (
    attribute(element, "class")?.split(/\s+/).includes("clip") ||
    attribute(element, "data-bestgen-scene") !== undefined ||
    attribute(element, "data-bestgen-group") !== undefined
  )
    throw new Error("Поместите событие плеера в отдельный скрытый div внутри сцены или main.");
  if (
    action === "skin" &&
    !["pink", "blue", "auto"].includes(attribute(element, "data-value") ?? "")
  )
    throw new Error("Укажите облик Бестича — pink, blue или auto.");
  const time = attribute(element, "data-start");
  if (time !== undefined && (!time.trim() || !Number.isFinite(Number(time)) || Number(time) < 0))
    throw new Error("Укажите для события урока числовой data-start в секундах.");
  if (state !== undefined && !lessonContract.states.includes(state))
    throw new Error(`Неизвестное состояние Бестича «${state}».`);
  if (action !== undefined && !lessonContract.actions.includes(action))
    throw new Error(`Неизвестное действие плеера «${action}».`);
  return true;
}
