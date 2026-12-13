import { z } from "zod";
import { listNarrationFragments } from "../narration/narration-jobs";
import { narrationSettings } from "../narration/speech-provider";
import { variantNarration } from "../narration/variant-narration";
import type { TurnFile } from "./turn-files";

export type AgentNarrationDraft = {
  originalSource: string;
  originalTextVersion: string;
  changes: () => Promise<TurnFile[]>;
  stagedAudio: Set<string>;
};

export const narrationCommands = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("settings") }),
  z.object({ operation: z.literal("variant") }),
  z.object({ operation: z.literal("fragments") }),
]);

export function narrationInstructions(helper: string) {
  return `Для работы с озвучкой используй bun "${helper}" --settings, --variant или --fragments.`;
}

export function agentNarration(workspace: string, variantFolder: string, draft?: AgentNarrationDraft) {
  const inputs = draft ? workspace : variantFolder;
  return {
    exportRequested: () => false,
    async execute(input: z.infer<typeof narrationCommands>, _signal: AbortSignal) {
      switch (input.operation) {
        case "settings":
          return { settings: await narrationSettings() };
        case "variant":
          return { variant: await variantNarration(inputs) };
        case "fragments":
          return listNarrationFragments(inputs, variantFolder);
      }
    },
  };
}
