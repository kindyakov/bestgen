import { z } from "zod";
import type { LiveSpeechCatalog, SpeechModel } from "../catalog/models";

export const speechWord = z.object({
  word: z.string(),
  start: z.number().min(0),
  end: z.number().min(0),
});
export type TimedWord = z.infer<typeof speechWord>;

export type SpeechTransport = { token: string; fetcher: typeof fetch; signal?: AbortSignal };
export type SpeechInput = SpeechTransport & {
  model: string;
  voice: string;
  text: string;
  instructions?: string;
  instructionField?: "instructions" | "speech_metadata.style";
};
type TranscriptionInput = SpeechTransport & {
  audio: Uint8Array<ArrayBuffer>;
  extension?: "wav" | "mp3";
};

export type SpeechAudio = {
  bytes: Uint8Array<ArrayBuffer>;
  extension: "mp3" | "wav";
  duration: number;
};

export type SpeechAdapter = {
  name: string;
  tokenName: string;
  defaultModel: string;
  models: readonly SpeechModel[];
  synthesize: (input: SpeechInput) => Promise<SpeechAudio>;
  transcribe: (input: TranscriptionInput) => Promise<TimedWord[]>;
  catalog: (transport: SpeechTransport) => Promise<LiveSpeechCatalog | undefined>;
  checkConnection?: (model: string, transport: SpeechTransport) => Promise<void>;
};
