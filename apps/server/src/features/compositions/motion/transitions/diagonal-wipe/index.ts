import type { MotionEffect } from "../../types";

export const effect = {
  id: "diagonal-wipe",
  kind: "transition",
  name: "Диагональная шторка",
  description: "Новый кадр раскрывается за движущейся диагональю.",
  duration: 0.55,
  css: `[data-bgm-to="TOKEN"] { clip-path: polygon(0 0, clamp(0%, calc(var(--bgm-stitch) * 200%), 100%) 0, clamp(0%, calc(var(--bgm-stitch) * 200% - 100%), 100%) 100%, 0 100%); }`,
} satisfies MotionEffect;
