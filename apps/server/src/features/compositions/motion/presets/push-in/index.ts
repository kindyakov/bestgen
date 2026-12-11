import type { MotionEffect } from "../../types";

export const effect = {
  id: "push-in",
  kind: "preset",
  name: "Наезд камеры",
  description: "Кадр плавно приближается за время сцены.",
  duration: 2.5,
  css: `[data-bgm-in="TOKEN"] { scale: calc(1 + var(--bgm) * 0.075); }`,
} satisfies MotionEffect;
