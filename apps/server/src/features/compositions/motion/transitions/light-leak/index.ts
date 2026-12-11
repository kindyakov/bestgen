import type { MotionEffect } from "../../types";

export const effect = {
  id: "light-leak",
  kind: "transition",
  name: "Засветка",
  description: "Тёплая вспышка скрывает смену сцен.",
  duration: 0.42,
  css: `[data-bgm-to="TOKEN"] { opacity: clamp(0, calc(var(--bgm-stitch) * 4 - 1.5), 1); }
[data-bgm-flash="TOKEN"] { position: absolute; inset: 0; z-index: 2147483647; background: radial-gradient(ellipse at 18% 62%, #fff8df 10%, #ffc879 55%, #f8562b 100%); opacity: calc(1 - abs(2 * var(--bgm-stitch) - 1)); pointer-events: none; }`,
} satisfies MotionEffect;
