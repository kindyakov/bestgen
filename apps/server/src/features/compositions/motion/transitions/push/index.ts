import type { MotionEffect } from "../../types";

export const effect = {
  id: "push",
  kind: "transition",
  name: "Сдвиг",
  description: "Следующая сцена выталкивает предыдущую влево.",
  duration: 0.48,
  css: `[data-bgm-from="TOKEN"] { translate: calc(-100% * var(--bgm-stitch)) 0; }
[data-bgm-to="TOKEN"] { translate: calc(100% * (1 - var(--bgm-stitch))) 0; }`,
} satisfies MotionEffect;
