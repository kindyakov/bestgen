import { errorKind, logger } from "@bestgen/logging";
import createClient from "openapi-fetch";
import { z } from "zod";
import { speechProvider } from "./speech-provider";

const log = logger("narration");
const word = z.object({ word: z.string(), start: z.number().min(0), end: z.number().min(0) });
const timestamped = z.object({ words: z.array(word).min(1) });
type TimedWord = z.infer<typeof word>;

type TranscriptionApi = {
  "/audio/transcriptions": {
    post: {
      requestBody: {
        content: {
          "application/json": {
            file: string;
            model: string;
            response_format: "verbose_json";
            timestamp_granularities: ["word"];
          };
          "multipart/form-data": {
            file: File;
            model: string;
            response_format: "verbose_json";
            "timestamp_granularities[]": "word";
          };
        };
      };
      responses: { 200: { content: { "application/json": unknown } } };
    };
  };
};

export async function speechWords(
  audio: Uint8Array<ArrayBuffer>,
  fetcher: typeof fetch = fetch,
  settings = speechProvider(),
) {
  const { name: provider, baseUrl, token } = settings;
  if (!token) throw new Error(`Укажите API-ключ ${provider} в настройках озвучки.`);
  const model = process.env.BESTGEN_ASR_MODEL ?? "openai/whisper-1";
  const client = createClient<TranscriptionApi>({
    baseUrl,
    headers: { Authorization: `Bearer ${token}` },
    fetch: fetcher,
  });
  const started = performance.now();
  const signal = AbortSignal.timeout(90_000);
  const request =
    provider === "PolzaAI"
      ? client.POST("/audio/transcriptions", {
          body: {
            file: `data:audio/wav;base64,${Buffer.from(audio).toString("base64")}`,
            model,
            response_format: "verbose_json",
            timestamp_granularities: ["word"],
          },
          signal,
        })
      : client.POST("/audio/transcriptions", {
          body: {
            file: new File([audio], "narration.wav", { type: "audio/wav" }),
            model,
            response_format: "verbose_json",
            "timestamp_granularities[]": "word",
          },
          bodySerializer(body) {
            const form = new FormData();
            for (const [field, value] of Object.entries(body)) {
              if (typeof value === "string" || value instanceof File) form.append(field, value);
            }
            return form;
          },
          signal,
        });
  const { data, response } = await request.catch((error: unknown) => {
    log.warn({ provider, model, errorType: errorKind(error) }, "speech.timing_request_failed");
    throw error;
  });
  const fields = {
    provider,
    model,
    status: response.status,
    durationMs: Math.round(performance.now() - started),
  };
  if (!response.ok) {
    log.warn(fields, "speech.timing_rejected");
    throw new Error(`${provider} вернул HTTP ${response.status} при распознавании озвучки.`);
  }
  const parsed = timestamped.safeParse(data);
  if (!parsed.success) {
    log.warn(fields, "speech.timing_missing");
    throw new Error(`${provider} не вернул временные метки слов для озвучки.`);
  }
  log.info({ ...fields, words: parsed.data.words.length }, "speech.timing_received");
  return parsed.data.words;
}

function tokens(text: string) {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .replaceAll("ё", "е")
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

export function resolveSpeechCues(
  cues: readonly string[],
  words: readonly TimedWord[],
  duration: number,
) {
  const spoken = words.flatMap((entry) =>
    tokens(entry.word).map((token) => ({ token, start: entry.start })),
  );
  return new Map(
    cues.map((cue) => {
      const phrase = tokens(cue);
      const matches = spoken.filter(
        (entry, index) =>
          phrase.length > 0 &&
          entry.start < duration &&
          phrase.every((token, offset) => spoken[index + offset]?.token === token),
      );
      const [match] = matches;
      if (!match || matches.length !== 1)
        throw new Error(
          `Фраза «${cue}» ${matches.length ? "повторяется" : "не найдена"} в озвучке. Укажите уникальную фразу из записи.`,
        );
      return [cue, match.start] as const;
    }),
  );
}
