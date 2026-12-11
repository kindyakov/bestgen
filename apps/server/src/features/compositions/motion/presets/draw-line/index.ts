import type { MotionEffect } from "../../types";

export const effect = {
  id: "draw-line",
  kind: "preset",
  name: "Рисование линий",
  description:
    "Обводки SVG прорисовываются по длине. На сценах без обводок появляется линия-акцент.",
  duration: 0.8,
  css: `[data-bgm-line="TOKEN"] { stroke-dasharray: 1; stroke-dashoffset: calc(1 - var(--bgm)); }
[data-bgm-accent="TOKEN"] { position: absolute; inset: auto 8% 10%; height: 0.4%; background: currentColor; pointer-events: none; transform-origin: left center; scale: var(--bgm) 1; z-index: 20; }`,
} satisfies MotionEffect;
