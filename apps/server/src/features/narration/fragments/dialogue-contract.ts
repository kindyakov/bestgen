import { z } from "zod";

const name = z.string().trim().min(1).max(200);
const instructions = z.string().trim().max(2000).optional();
const speaker = z.object({
  id: name.refine((value) => !/[:\r\n]/u.test(value)),
  voice: name,
});
const line = z.object({ speaker: name, text: z.string().trim().min(1), instructions });

export const narrationDialogueSnapshot = z.object({
  speakers: z.tuple([speaker, speaker]),
  lines: z.array(line).min(2),
});

export type NarrationDialogueSnapshot = z.infer<typeof narrationDialogueSnapshot>;
export const voiceDialogueInput = narrationDialogueSnapshot
  .extend({ id: name, model: name.optional(), instructions })
  .refine(({ speakers, lines }) => {
    const participants = new Set(lines.map(({ speaker }) => speaker));
    return (
      participants.size === 2 &&
      speakers.every(({ id }) => participants.has(id)) &&
      speakers[0].id !== speakers[1].id &&
      speakers[0].voice !== speakers[1].voice
    );
  }, "Для диалога нужны реплики двух разных дикторов с разными встроенными голосами Gemini.");

export type VoiceDialogueInput = z.infer<typeof voiceDialogueInput>;
