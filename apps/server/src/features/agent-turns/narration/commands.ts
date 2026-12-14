import { z } from "zod";
import { voiceDialogueInput } from "../../narration/fragments/dialogue-contract";
import { chooseNarrationTake, listNarrationFragments } from "../../narration/takes/selection";
import { createDraftNarrationTake } from "../../narration/takes/rerecord";
import { createNarration, listNarrationJobs } from "../../narration/jobs/lifecycle";
import { narrationJobInput } from "../../narration/jobs/contract";
import { planNarrationJob } from "../../narration/jobs/input";
import { createVoiceDialogue } from "../../narration/takes/voices";
import { pendingNarration, transcribeNarration } from "../../narration/recording/transcription";
import {
  narrationPronunciation,
  pronunciationDictionary,
  readPronunciationDictionary,
  writePronunciationDictionary,
} from "../../narration/persistence/pronunciation";
import {
  narrationFragmentId,
  narrationFragmentSelection,
  narrationTakeInput,
} from "../../narration/takes/catalogue";
import { narrationSettings } from "../../narration/providers/settings/studio";
import {
  saveVariantNarration,
  variantNarration,
  variantNarrationUpdate,
} from "../../narration/providers/settings/variant";
import type { TurnIdentity } from "../edits/turn-receipt";
import type { TurnFile } from "../edits/turn-files";

export type AgentNarrationDraft = {
  originalSource: string;
  originalTextVersion: string;
  changes: () => Promise<TurnFile[]>;
  preconditions?: (entries: TurnFile[]) => TurnFile[];
  turn?: TurnIdentity;
  onStagedAudio: (file: string) => void;
  onStagedClip?: (file: string, text: string, duration: number) => Promise<void>;
};

const assemblyOptions = narrationJobInput.omit({
  force: true,
  fingerprint: true,
  allowTimingRecognition: true,
});
const recognition = z.object({ allowRecognition: z.boolean().optional() });

export const narrationCommands = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("settings") }),
  z.strictObject({ operation: z.literal("variant"), update: variantNarrationUpdate.optional() }),
  z.strictObject({ operation: z.literal("recording") }),
  z.strictObject({ operation: z.literal("fragments") }),
  z.strictObject({ operation: z.literal("jobs") }),
  voiceDialogueInput.safeExtend({ operation: z.literal("dialogue") }).strict(),
  z.strictObject({
    operation: z.literal("pronunciation"),
    entries: pronunciationDictionary.optional(),
  }),
  narrationTakeInput
    .safeExtend({ operation: z.literal("take"), fragment: narrationFragmentId })
    .strict(),
  narrationFragmentSelection
    .extend({ operation: z.literal("select"), fragment: narrationFragmentId })
    .strict(),
  recognition
    .extend({ operation: z.literal("check"), mode: z.enum(["text", "words"]).optional() })
    .strict(),
  assemblyOptions.extend({ operation: z.literal("plan") }).strict(),
  assemblyOptions.extend({ operation: z.literal("assemble") }).strict(),
  assemblyOptions.extend({ operation: z.literal("sync"), ...recognition.shape }).strict(),
  z.strictObject({ operation: z.literal("export") }),
]);

type Command = z.infer<typeof narrationCommands>;

export function narrationInstructions(helper: string) {
  return [
    'Для озвучки по просьбе автора используй bun "' +
      helper +
      '" --settings, --variant, --recording, --fragments, --pronunciation или --jobs. Эти команды читают данные независимо.',
    'Передавай другие операции в JSON-файле командой bun "' +
      helper +
      '" "<файл.json>". Поле operation задаёт действие.',
    "variant с update меняет сохранённые настройки варианта. По умолчанию сохраняй выбор автора. Для отдельных реплик задай model, voice и instructions в {lines:[{id,text,model?,voice?,instructions?}]} только по задаче.",
    "Для двух встроенных голосов Gemini dialogue принимает id, speakers [{id,voice},{id,voice}], lines [{speaker,text,instructions?}], необязательные model и instructions. Для большего числа участников укажи отдельные lines с нужными голосами.",
    "pronunciation с entries заменяет словарь варианта. Сохрани прежние записи и добавляй правило для нужного слова или уникальной фразы, если оно должно сработать в одном месте.",
    "take принимает fragment из fragments, mode reuse или new и необязательный originalTake. select принимает fragment и take. Новый дубль создавай только по запросу автора. При неизвестном результате дай автору подтвердить повтор в Studio.",
    "plan оценивает новые фрагменты. assemble собирает дорожку из готовых дублей с необязательными duration и speed. sync пересчитывает монтаж по data-bestgen-cue. check сверяет готовую речь. Платное распознавание через allowRecognition, распознавание для пауз через allowPauseRecognition и ускорение через approvedSpeed требуют согласия автора.",
    "Для отдельных аудиоклипов бери возвращённые file и duration: размещай их в index.html как audio с уникальными id, относительным src, числовыми data-start, data-duration и подходящим data-track-index. Не добавляй data-hidden для озвучки, он отключает звук. Без controls элемент audio и так невидим. В ответе дай ссылку на реальный файл с префиксом ./.",
    "export ставит в очередь MP4 после применения правки. Выбирай операции и порядок по задаче автора.",
  ].join("\n");
}

export function agentNarration(
  workspace: string,
  variantFolder: string,
  draft?: AgentNarrationDraft,
) {
  const inputs = draft ? workspace : variantFolder;
  let exportRequested = false;
  return {
    exportRequested: () => exportRequested,
    async execute(input: Command, signal: AbortSignal) {
      signal.throwIfAborted();
      switch (input.operation) {
        case "settings":
          return { settings: await narrationSettings() };
        case "variant":
          return {
            variant: input.update
              ? await saveVariantNarration(inputs, input.update)
              : await variantNarration(inputs),
          };
        case "recording":
          return pendingNarration(inputs, variantFolder);
        case "fragments":
          return listNarrationFragments(inputs, variantFolder);
        case "jobs":
          return listNarrationJobs(variantFolder);
        case "dialogue": {
          const result = await createVoiceDialogue(
            workspace,
            input,
            signal,
            undefined,
            variantFolder,
            inputs,
          );
          await draft?.onStagedClip?.(
            result.file,
            input.lines.map((line) => line.text).join(" "),
            result.duration,
          );
          return result;
        }
        case "pronunciation": {
          const entries = input.entries
            ? await writePronunciationDictionary(inputs, input.entries)
            : await readPronunciationDictionary(inputs);
          return { entries, effective: await narrationPronunciation(inputs) };
        }
        case "take":
          return createDraftNarrationTake(inputs, variantFolder, input.fragment, input, signal);
        case "select":
          return chooseNarrationTake(inputs, input.fragment, input.take, variantFolder);
        case "check":
          return transcribeNarration(
            inputs,
            input.mode ?? "words",
            input.allowRecognition === true,
            signal,
            variantFolder,
          );
        case "plan":
          return planNarrationJob(inputs, input, variantFolder);
        case "assemble":
        case "sync": {
          const changes = await draft?.changes();
          const staging = draft &&
            changes && {
              variantFolder,
              originalSource: draft.originalSource,
              originalTextVersion: draft.originalTextVersion,
              changes,
              preconditions: draft.preconditions?.(changes),
              turn: draft.turn,
              workspaceState: true,
              onStagedAudio: draft.onStagedAudio,
            };
          const file = await createNarration(inputs, input.duration, signal, staging, {
            readyOnly: true,
            approvedSpeed: input.approvedSpeed,
            speed: input.speed,
            allowPauseRecognition: input.allowPauseRecognition,
            allowTimingRecognition: input.operation === "sync" && input.allowRecognition === true,
          });
          return { file, recording: (await variantNarration(inputs)).recording };
        }
        case "export":
          exportRequested = true;
          return { requested: true };
      }
    },
  };
}
