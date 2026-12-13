import { z } from "zod";
import { NarrationFragmentError } from "./narration-fragment-error";
import {
  pronunciationResolver,
  type NarrationFragmentPlan,
  type NarrationPronunciation,
} from "./narration-fragment-plan";
import { digest } from "./narration-pending";
import { narrationScript, spokenNarrationText } from "./narration-script";
import type { NarrationSelection } from "./speech-provider";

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

export function planNarrationDialogue(
  input: NarrationDialogueSnapshot,
  selection: NarrationSelection,
  pronunciation: NarrationPronunciation[],
  audioTags: boolean,
): NarrationFragmentPlan {
  const pronounce = pronunciationResolver(pronunciation);
  const appliedRules = new Map<string, NarrationPronunciation>();
  const lines = input.lines.map(({ speaker, text, instructions }) => {
    if (narrationScript(text).pauses.length)
      throw new NarrationFragmentError("text", "Для точных пауз озвучьте реплики отдельно.");
    const spoken = pronounce(text);
    for (const rule of spoken.pronunciation) appliedRules.set(rule.word, rule);
    const synthesisText = (
      audioTags ? spoken.synthesisText : spokenNarrationText(spoken.synthesisText)
    ).trim();
    if (!spokenNarrationText(synthesisText).trim())
      throw new NarrationFragmentError("text", "Добавьте слова в каждую реплику диалога.");
    return {
      speaker,
      text: synthesisText,
      instructions: (instructions ?? selection.instructions) || undefined,
    };
  });
  const dialogue = { speakers: input.speakers, lines };
  const text = input.lines.map((line) => line.text).join("\n");
  const synthesisText = lines.map((line) => line.text).join("\n");
  const spokenText = spokenNarrationText(synthesisText);
  const id = digest(JSON.stringify(["gemini-dialogue", selection.model, dialogue]));
  return {
    ...selection,
    hash: id,
    fragments: [
      {
        id,
        takeKey: id,
        text,
        synthesisText,
        ...(spokenText !== synthesisText && { spokenText }),
        pronunciation: [...appliedRules.values()],
        dialogue,
      },
    ],
  };
}
