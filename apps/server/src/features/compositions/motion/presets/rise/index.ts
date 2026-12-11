import type { MotionEffect } from "../../types";

export const effect = {
  id: "rise",
  kind: "preset",
  name: "Плавный подъём",
  description: "Сцена плавно поднимается и набирает непрозрачность.",
  duration: 0.55,
  css: `[data-bgm-in="TOKEN"] { opacity: var(--bgm); translate: 0 calc((1 - var(--bgm)) * 6%); }`,
} satisfies MotionEffect;
