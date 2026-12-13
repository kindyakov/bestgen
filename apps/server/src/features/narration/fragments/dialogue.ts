import type { NarrationDialogueSnapshot } from "./dialogue-contract";
import { NarrationFragmentError } from "../providers/request-error";
import {
  pronunciationResolver,
  type NarrationFragmentPlan,
  type NarrationPronunciation,
} from "./plan";
import { digest } from "../../../infrastructure/digests";
import { narrationScript, spokenNarrationText } from "./script";
import type { NarrationSelection } from "../providers/settings/studio";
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
