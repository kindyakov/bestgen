import type { MotionEffect } from "../../types";

export const effect = {
  id: "zoom-blur",
  kind: "transition",
  name: "Наезд с размытием",
  description: "Кадры соединяются быстрым приближением и расфокусировкой.",
  duration: 0.5,
  css: `[data-bgm-from="TOKEN"] { scale: calc(1 + var(--bgm-stitch) * 0.22); filter: blur(calc(var(--bgm-stitch) * 12px)); }
[data-bgm-to="TOKEN"] { scale: calc(1.13 - var(--bgm-stitch) * 0.13); opacity: var(--bgm-stitch); filter: blur(calc((1 - var(--bgm-stitch)) * 12px)); }`,
} satisfies MotionEffect;
