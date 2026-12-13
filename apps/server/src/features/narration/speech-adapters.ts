import { speechAudioInfo } from "@bestgen/hyperframes/media";
import { logger } from "@bestgen/logging";
import { z } from "zod";
import {
  checkGeminiConnection,
  geminiSpeech,
  geminiTranscribe,
  listGeminiSpeechModels,
} from "./gemini-speech";
import {
  speechRejection,
  speechRejectionReason,
  unknownSpeechOutcome,
} from "./narration-fragment-error";
import { wrapNarrationPcm } from "./narration-wave";
import {
  builtInSpeechModels,
  defaultGeminiSpeechModel,
  geminiSpeechModels,
  parseSpeechCatalog,
  type LiveSpeechCatalog,
  type SpeechModel,
} from "./speech-catalog";

const log = logger("narration");
const word = z.object({ word: z.string(), start: z.number().min(0), end: z.number().min(0) });
const timestamped = z.object({ words: z.array(word).min(1) });
export type TimedWord = z.infer<typeof word>;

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

function jsonBody(value: object) {
  return { body: JSON.stringify(value), headers: { "content-type": "application/json" } };
}

function routerTranscription(
  audio: Uint8Array<ArrayBuffer>,
  model: string,
  extension: "wav" | "mp3",
) {
  const body = new FormData();
  body.append(
    "file",
    new File([audio], `narration.${extension}`, {
      type: extension === "mp3" ? "audio/mpeg" : "audio/wav",
    }),
  );
  body.append("model", model);
  body.append("response_format", "verbose_json");
  body.append("timestamp_granularities[]", "word");
  return { body };
}

function polzaTranscription(
  audio: Uint8Array<ArrayBuffer>,
  model: string,
  extension: "wav" | "mp3",
) {
  return jsonBody({
    file: `data:audio/${extension === "mp3" ? "mpeg" : "wav"};base64,${Buffer.from(audio).toString("base64")}`,
    model,
    response_format: "verbose_json",
    timestamp_granularities: ["word"],
  });
}

function aggregator({
  id,
  name,
  baseUrl,
  tokenName,
  defaultModel,
  catalogPath,
  speechFormat,
  wrapPcm,
  transcriptionBody,
}: {
  id: keyof typeof builtInSpeechModels;
  name: string;
  baseUrl: string;
  tokenName: string;
  defaultModel: string;
  catalogPath: string;
  speechFormat?: "mp3";
  wrapPcm: boolean;
  transcriptionBody: (
    audio: Uint8Array<ArrayBuffer>,
    model: string,
    extension: "wav" | "mp3",
  ) => RequestInit;
}): SpeechAdapter {
  async function request(
    path: string,
    { token, fetcher, signal }: SpeechTransport,
    init: RequestInit,
    timeoutMs: number,
  ) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    const url = baseUrl + path;
    return fetcher(
      new Request(url, {
        ...init,
        headers,
        redirect: "error",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      }),
    );
  }

  return {
    name,
    tokenName,
    defaultModel,
    models: builtInSpeechModels[id],
    async synthesize({ model, voice, text, instructions, instructionField, ...transport }) {
      const started = performance.now();
      const response = await request(
        "/audio/speech",
        transport,
        {
          method: "POST",
          ...jsonBody({
            model,
            voice,
            input: text,
            ...(speechFormat && { response_format: speechFormat }),
            ...(instructions && instructionField === "instructions" && { instructions }),
            ...(instructions &&
              instructionField === "speech_metadata.style" && {
                provider: {
                  options: { "google-ai-studio": { speech_metadata: { style: instructions } } },
                },
              }),
          }),
        },
        90_000,
      ).catch(() => {
        log.warn({ provider: name }, "speech.request_failed");
        throw unknownSpeechOutcome(name);
      });
      const fields = {
        provider: name,
        status: response.status,
        durationMs: Math.round(performance.now() - started),
      };
      if (!response.ok) {
        log.warn(fields, "speech.rejected");
        const detail = await response.text().catch(() => "");
        throw speechRejection(response, name, speechRejectionReason(detail));
      }
      const bytes = new Uint8Array(
        await response.arrayBuffer().catch(() => {
          throw unknownSpeechOutcome(name);
        }),
      );
      if (!bytes.length) throw new Error("Провайдер вернул пустую запись.");
      const mime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
      log.info({ ...fields, bytes: bytes.length }, "speech.received");
      if (mime === "audio/pcm" && wrapPcm) return { ...wrapNarrationPcm(bytes), extension: "wav" };
      return { bytes, ...(await speechAudioInfo(bytes)) };
    },
    async transcribe({ audio, extension = "wav", ...transport }) {
      const model = process.env.BESTGEN_ASR_MODEL ?? "openai/whisper-1";
      const started = performance.now();
      const response = await request(
        "/audio/transcriptions",
        transport,
        {
          method: "POST",
          ...transcriptionBody(audio, model, extension),
        },
        90_000,
      ).catch(() => {
        log.warn({ provider: name }, "speech.timing_request_failed");
        throw new Error(`Не удалось получить временные метки от ${name}.`);
      });
      const fields = {
        provider: name,
        status: response.status,
        durationMs: Math.round(performance.now() - started),
      };
      if (!response.ok) {
        log.warn(fields, "speech.timing_rejected");
        throw new Error(`${name} вернул HTTP ${response.status} при распознавании озвучки.`);
      }
      const parsed = timestamped.safeParse(await response.json().catch(() => undefined));
      if (!parsed.success) {
        log.warn(fields, "speech.timing_missing");
        throw new Error(`${name} не вернул временные метки слов для озвучки.`);
      }
      log.info({ ...fields, words: parsed.data.words.length }, "speech.timing_received");
      return parsed.data.words;
    },
    async catalog(transport) {
      try {
        const response = await request(catalogPath, transport, { method: "GET" }, 10_000);
        if (response.ok) return parseSpeechCatalog(await response.json(), id, transport.token);
      } catch {
        // Built-in suggestions and manual entry are available offline.
      }
    },
  };
}

export const speechAdapters: Record<"routerai" | "polza" | "gemini", SpeechAdapter> = {
  routerai: aggregator({
    id: "routerai",
    name: "RouterAI",
    baseUrl: "https://routerai.ru/api/v1",
    tokenName: "ROUTERAI_API_KEY",
    defaultModel: "x-ai/grok-voice-tts-1.0",
    catalogPath: "/models",
    wrapPcm: true,
    transcriptionBody: routerTranscription,
  }),
  polza: aggregator({
    id: "polza",
    name: "PolzaAI",
    baseUrl: "https://polza.ai/api/v1",
    tokenName: "POLZA_API_KEY",
    defaultModel: "openai/gpt-4o-mini-tts",
    catalogPath: "/models?type=tts",
    speechFormat: "mp3",
    wrapPcm: false,
    transcriptionBody: polzaTranscription,
  }),
  gemini: {
    name: "Google Gemini",
    tokenName: "GEMINI_API_KEY",
    defaultModel: defaultGeminiSpeechModel,
    models: geminiSpeechModels,
    checkConnection: checkGeminiConnection,
    synthesize: geminiSpeech,
    async transcribe({ extension, ...input }) {
      const { words } = await geminiTranscribe({
        ...input,
        mimeType: extension === "mp3" ? "audio/mp3" : "audio/wav",
        timestamps: true,
      });
      return words!;
    },
    catalog: listGeminiSpeechModels,
  },
};
