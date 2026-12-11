import type { MotionEffect } from "../../types";

export const effect = {
  id: "stagger",
  kind: "preset",
  name: "Текст каскадом",
  description: "Строки и текстовые блоки появляются друг за другом.",
  duration: 0.72,
  css: `[data-bgm-part="TOKEN"] { opacity: var(--bgm-part); translate: 0 calc((1 - var(--bgm-part)) * 0.65em); }`,
} satisfies MotionEffect;
