import { effect as stagger } from "./presets/stagger";
import { effect as maskReveal } from "./presets/mask-reveal";
import { effect as drawLine } from "./presets/draw-line";
import { effect as pushIn } from "./presets/push-in";
import { effect as rise } from "./presets/rise";
import { effect as crossfade } from "./transitions/crossfade";
import { effect as push } from "./transitions/push";
import { effect as diagonalWipe } from "./transitions/diagonal-wipe";
import { effect as zoomBlur } from "./transitions/zoom-blur";
import { effect as lightLeak } from "./transitions/light-leak";
import type { MotionEffect } from "./types";

const effects: MotionEffect[] = [
  stagger,
  maskReveal,
  drawLine,
  pushIn,
  rise,
  crossfade,
  push,
  diagonalWipe,
  zoomBlur,
  lightLeak,
];

export const motionCatalog = effects.map(({ css: _css, ...item }) => item);
export const effectById = new Map(effects.map((effect) => [effect.id, effect]));
