import { z } from "zod";

export const presetIds = ["stagger", "mask-reveal", "draw-line", "push-in", "rise"] as const;
export const transitionIds = [
  "crossfade",
  "push",
  "diagonal-wipe",
  "zoom-blur",
  "light-leak",
] as const;
export const presetId = z.enum(presetIds);
export const transitionId = z.enum(transitionIds);
export const easing = z.enum(["linear", "smooth", "ease-out"]);
export const motionDuration = z.number().finite().min(0.1).max(5);

export const motionChange = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("preset"),
    scene: z.string().min(1).max(200),
    effect: presetId.nullable(),
    duration: motionDuration.optional(),
    easing: easing.optional(),
  }),
  z.object({
    kind: z.literal("transition"),
    scene: z.string().min(1).max(200),
    from: z.string().min(1).max(200),
    effect: transitionId.nullable(),
    duration: motionDuration.optional(),
    easing: easing.optional(),
  }),
]);

export type MotionChange = z.infer<typeof motionChange>;
export type MotionEffect = {
  id: (typeof presetIds)[number] | (typeof transitionIds)[number];
  kind: MotionChange["kind"];
  name: string;
  description: string;
  duration: number;
  css: string;
};
