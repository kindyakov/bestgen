import type { MotionChange } from "./types";

export function installMotion(
  change: MotionChange & { duration: number },
  token: string,
  outgoingAuthorId?: string,
) {
  const marker = `data-bgm-${change.kind}`;
  const scene = [...document.querySelectorAll("[data-bgm-preset],[data-bgm-transition]")].find(
    (element) => element.getAttribute(marker) === token,
  )?.parentElement;
  if (!scene) return;
  const start = () => Number(scene.getAttribute("data-start") ?? 0);
  const duration = () => Number(scene.getAttribute("data-duration") ?? 0);
  const progress = (seconds: number, length: number) => {
    const t = Math.max(0, Math.min(1, seconds / length));
    if (change.easing === "linear") return t;
    if (change.easing === "ease-out") return 1 - (1 - t) ** 3;
    return t * t * (3 - 2 * t);
  };
  const root = scene.closest("[data-composition-id]") ?? document;
  const numberOf = (element: Element, attribute: string) => Number(element.getAttribute(attribute));
  const disabled = (element: Element) => element.hasAttribute("data-hidden");

  if (change.kind === "preset") {
    const targets =
      change.effect === "stagger"
        ? [...scene.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6,p,li,[data-bgm-text]")].slice(
            0,
            24,
          )
        : [];
    if (change.effect === "stagger" && !targets.length) targets.push(scene);
    for (const element of targets) element.dataset.bgmPart = token;
    if (change.effect === "draw-line") {
      const lines = [
        ...scene.querySelectorAll<SVGGeometryElement>("svg path,svg line,svg polyline"),
      ].filter((line) => getComputedStyle(line).stroke !== "none");
      for (const line of lines) {
        line.setAttribute("pathLength", "1");
        line.dataset.bgmLine = token;
      }
      if (!lines.length) {
        const accent = document.createElement("span");
        accent.dataset.bgmAccent = token;
        accent.setAttribute("aria-hidden", "true");
        scene.append(accent);
      }
    }
    scene.dataset.bgmIn = token;
    function render(time: number) {
      const length = Math.min(change.duration, duration() || change.duration);
      const elapsed = time - start();
      scene!.style.setProperty("--bgm", String(progress(elapsed, length)));
      const step = targets.length > 1 ? (length * 0.55) / (targets.length - 1) : 0;
      for (const [index, element] of targets.entries()) {
        const span = targets.length > 1 ? length * 0.45 : length;
        element.style.setProperty("--bgm-part", String(progress(elapsed - index * step, span)));
      }
    }
    window.addEventListener("hf-seek", (event) =>
      render((event as CustomEvent<{ time: number }>).detail.time),
    );
    render(0);
    return;
  }

  const next = scene;
  const { from } = change;
  let previous: Element | undefined;
  let held: HTMLElement | undefined;
  let flash: HTMLElement | undefined;
  function render(time: number) {
    previous ??= [...root.querySelectorAll("[data-start][data-duration]")].find(
      (item) =>
        item !== next && (item.getAttribute("data-hf-id") === from || item.id === outgoingAuthorId),
    );
    if (!(previous instanceof HTMLElement) || !(next instanceof HTMLElement)) return;
    const end = numberOf(previous, "data-start") + numberOf(previous, "data-duration");
    const length = Math.min(change.duration, duration(), numberOf(previous, "data-duration"));
    const elapsed = time - start();
    const active =
      elapsed >= 0 &&
      elapsed < length &&
      Math.abs(end - start()) <= 0.001 &&
      numberOf(previous, "data-track-index") === numberOf(next, "data-track-index") &&
      !disabled(previous) &&
      !disabled(next);
    if (!active) {
      if (held) {
        if (held.dataset.bgmFrom === token) delete held.dataset.bgmFrom;
        if (time >= end || time < numberOf(held, "data-start") || disabled(held))
          held.style.setProperty("visibility", "hidden", "important");
        else held.style.setProperty("visibility", "visible");
        held = undefined;
      }
      if (next.dataset.bgmTo === token) delete next.dataset.bgmTo;
      flash?.remove();
      return;
    }
    const value = String(progress(elapsed, length));
    held = previous;
    previous.style.setProperty("visibility", "visible", "important");
    previous.dataset.bgmFrom = token;
    previous.style.setProperty("--bgm-stitch", value);
    next.style.setProperty("--bgm-stitch", value);
    if (next.style.getPropertyValue("--bgm-z") === "") {
      const front = Math.max(
        Number(getComputedStyle(previous).zIndex) || 0,
        Number(getComputedStyle(next).zIndex) || 0,
      );
      next.style.setProperty("--bgm-z", String(front + 1));
    }
    next.dataset.bgmTo = token;
    if (change.effect === "light-leak") {
      flash ??= document.createElement("span");
      flash.dataset.bgmFlash = token;
      flash.setAttribute("aria-hidden", "true");
      flash.style.setProperty("--bgm-stitch", value);
      if (!flash.isConnected) next.parentElement?.append(flash);
    }
  }
  window.addEventListener("hf-seek", (event) => {
    const { time } = (event as CustomEvent<{ time: number }>).detail;
    render(time);
    queueMicrotask(() => {
      if (held && held.dataset.bgmFrom === token)
        held.style.setProperty("visibility", "visible", "important");
    });
  });
}
