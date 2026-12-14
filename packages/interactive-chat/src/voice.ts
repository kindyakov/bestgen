import { z } from "zod";
import { label } from "./style-catalog";

export const narrationSampleId = /^[a-f0-9]{64}$/;
const identity = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => !/\p{Cc}/u.test(value));

export const audioComponent = {
  name: "Audio",
  schema: z.strictObject({
    sample: z.string().regex(narrationSampleId).describe("ID from the local --voice-samples list."),
    title: label,
    provider: identity,
    model: identity,
    voice: identity,
  }),
};

export type VoiceSample = z.infer<typeof audioComponent.schema>;

export function voiceSamplesIn(nodes: { component: string; id: string }[]) {
  return nodes.flatMap(({ id: _id, component, ...props }) =>
    component === "Audio" ? [audioComponent.schema.parse(props)] : [],
  );
}

export function voiceSnapshotKey({ sample, provider, model, voice }: VoiceSample) {
  return `audio:${JSON.stringify([sample, provider, model, voice])}`;
}

export function voiceIdentity({ provider, model, voice }: VoiceSample) {
  return `${provider} · ${model} · ${voice}`;
}

export function voiceReplyText(
  instruction: string,
  voice: VoiceSample | undefined,
  comment: string,
) {
  return [
    instruction,
    ...(voice ? [`Голос: ${voice.title} (${voiceIdentity(voice)})`] : []),
    ...(comment ? [`Комментарий: ${comment}`] : []),
  ].join("\n");
}
