import type { MotionEffect } from "../../types";

export const effect = {
  id: "crossfade",
  kind: "transition",
  name: "Наплыв",
  description: "Следующая сцена постепенно проявляется поверх предыдущей.",
  duration: 0.48,
  css: `[data-bgm-to="TOKEN"] { opacity: var(--bgm-stitch); }`,
} satisfies MotionEffect;
