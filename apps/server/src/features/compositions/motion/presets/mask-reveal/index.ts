import type { MotionEffect } from "../../types";

export const effect = {
  id: "mask-reveal",
  kind: "preset",
  name: "Из-под маски",
  description: "Сцена открывается снизу вверх.",
  duration: 0.6,
  css: `[data-bgm-in="TOKEN"] { clip-path: inset(calc((1 - var(--bgm)) * 100%) 0 0); }`,
} satisfies MotionEffect;
