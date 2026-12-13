import { speechAudioInfo } from "@bestgen/hyperframes/media";
import { z } from "zod";
import type { NarrationDialogueSnapshot } from "./narration-dialogue-plan";
import {
  NarrationFragmentError,
  speechRejection,
  speechRejectionReason,
  unknownSpeechOutcome,
} from "./narration-fragment-error";
import { wrapNarrationPcm } from "./narration-wave";
import type { SpeechAudio, SpeechInput, SpeechTransport } from "./speech-adapters";
import { geminiSpeechModels, type LiveSpeechCatalog } from "./speech-catalog";

const endpoint = "https://generativelanguage.googleapis.com/v1beta";
const modelName = z.string().regex(/^(?:models\/)?[a-zA-Z0-9][a-zA-Z0-9._-]*$/);
const audioPart = z.object({ data: z.string().optional(), mime_type: z.string().optional() });
const step = z.object({ type: z.string(), content: z.array(z.unknown()).optional() });
const interaction = z.object({ status: z.literal("completed"), steps: z.array(step) });
const preview = z.object({
  candidates: z.array(
    z.object({
      finishReason: z.literal("STOP").optional(),
      content: z.object({
        parts: z.array(
          z.object({
            inlineData: z.object({ data: z.string(), mimeType: z.string() }).optional(),
          }),
        ),
      }),
    }),
  ),
});
const transcriptPart = z.object({
  type: z.literal("text"),
  text: z.string(),
  annotations: z.array(z.unknown()).optional(),
});
const seconds = z
  .string()
  .regex(/^\d+(?:\.\d{1,9})?s$/)
  .transform((value) => Number(value.slice(0, -1)));
const wordAnnotation = z
  .object({
    type: z.literal("word_info"),
    text: z.string().trim().min(1),
    start_offset: seconds,
    end_offset: seconds,
  })
  .refine(({ start_offset, end_offset }) => end_offset >= start_offset);

function jsonBody(value: object): RequestInit {
  return {
    method: "POST",
    body: JSON.stringify(value),
    headers: { "content-type": "application/json" },
  };
}

function googleModelName(model: string) {
  if (!modelName.safeParse(model).success)
    throw new NarrationFragmentError("model", "Укажите идентификатор модели Google Gemini.");
  return model.replace(/^models\//, "");
}

async function geminiRequest(
  path: string,
  { fetcher, token, signal }: SpeechTransport,
  action: string,
  init: RequestInit = {},
) {
  const timeout = AbortSignal.timeout(90_000);
  const synthesis = action === "Синтез речи";
  const headers = new Headers(init.headers);
  headers.set("x-goog-api-key", token);
  const response = await fetcher(
    new Request(endpoint + path, {
      ...init,
      headers,
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    }),
  ).catch(() => {
    if (synthesis) throw unknownSpeechOutcome("Google Gemini");
    throw new Error(`Не удалось связаться с Google Gemini: ${action}.`);
  });
  if (!response.ok) {
    const error = z
      .object({
        error: z.object({
          status: z.string().optional(),
          message: z.string().optional(),
          details: z.array(z.unknown()).optional(),
        }),
      })
      .safeParse(await response.json().catch(() => undefined));
    const metadata = error.data?.error;
    const reason = speechRejectionReason(JSON.stringify(metadata ?? {}));
    if (synthesis) {
      const retryInfo =
        metadata?.details?.flatMap((detail) => {
          const result = z.object({ retryDelay: seconds }).safeParse(detail);
          return result.success ? [result.data.retryDelay * 1000] : [];
        }) ?? [];
      throw speechRejection(response, "Google Gemini", reason, Math.max(0, ...retryInfo));
    }
    const invalidKey = reason === "access";
    const message =
      invalidKey || response.status === 401 || response.status === 403
        ? "Google Gemini отклонил API-ключ или доступ к сервису."
        : response.status === 404
          ? "Выбранная модель Google Gemini недоступна для этого ключа."
          : response.status === 429
            ? "Достигнут лимит запросов или квота Google Gemini."
            : "Google Gemini не выполнил запрос.";
    throw new Error(`${message} ${action} (HTTP ${response.status}).`);
  }
  return response;
}

export async function checkGeminiConnection(model: string, transport: SpeechTransport) {
  await geminiRequest(`/models/${googleModelName(model)}`, transport, "Проверка доступа к API");
}

export async function listGeminiSpeechModels(
  transport: SpeechTransport,
): Promise<LiveSpeechCatalog | undefined> {
  try {
    const listed = new Set<string>();
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({ pageSize: "1000" });
      if (pageToken) query.set("pageToken", pageToken);
      const response = await geminiRequest(`/models?${query}`, transport, "Обновление каталога");
      const page = z
        .object({
          models: z.array(z.object({ name: z.string() })).optional(),
          nextPageToken: z.string().optional(),
        })
        .parse(await response.json());
      for (const { name } of page.models ?? []) listed.add(name);
      if (pageToken && pageToken === page.nextPageToken) return undefined;
      pageToken = page.nextPageToken;
    } while (pageToken);
    return new Map(
      geminiSpeechModels
        .filter(({ id }) => listed.has(`models/${id}`))
        .map((model) => [model.id, { ...model, source: "api" }]),
    );
  } catch {
    return undefined;
  }
}

async function interactionOutput(body: object, transport: SpeechTransport, action: string) {
  const response = await geminiRequest(
    "/interactions",
    transport,
    action,
    jsonBody({ ...body, store: false }),
  );
  const parsed = interaction.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) throw new Error(`Google Gemini не завершил запрос. ${action}.`);
  return parsed.data.steps
    .filter(({ type }) => type === "model_output")
    .flatMap(({ content }) => content ?? []);
}

const isPreview = (model: string) =>
  model === "gemini-3.1-flash-tts-preview" || model === "gemini-2.5-pro-preview-tts";

async function readGeminiAudio(data?: string, mime?: string): Promise<SpeechAudio> {
  if (!data) throw new Error("Google Gemini вернул пустую запись.");
  if (!/^[\w+/]+={0,2}$/.test(data) || data.length % 4 === 1)
    throw new Error("Google Gemini вернул некорректную запись.");
  const bytes = new Uint8Array(Buffer.from(data, "base64"));
  const type = mime?.toLowerCase().split(";")[0];
  if (type === "audio/l16" || type === "audio/pcm") {
    if (bytes.length % 2 !== 0) throw new Error("Google Gemini вернул некорректную запись PCM.");
    const rate = mime?.match(/(?:^|;)\s*rate=(\d+)/i)?.[1];
    if (rate && Number(rate) !== 24_000)
      throw new Error("Google Gemini вернул запись с неподдерживаемой частотой PCM.");
    return { ...wrapNarrationPcm(bytes), extension: "wav" };
  }
  const info = await speechAudioInfo(bytes);
  if (info.extension !== "wav") throw new Error("Google Gemini не вернул запись в формате WAV.");
  return { bytes, ...info };
}

async function previewSpeech(
  model: string,
  text: string,
  speechConfig: object,
  transport: SpeechTransport,
) {
  const response = await geminiRequest(
    `/models/${model}:generateContent`,
    transport,
    "Синтез речи",
    jsonBody({
      contents: [{ parts: [{ text }] }],
      generationConfig: { responseModalities: ["AUDIO"], speechConfig },
    }),
  );
  const output = await response.json().catch(() => undefined);
  const refusal = z
    .object({
      promptFeedback: z.object({ blockReason: z.string() }).optional(),
      candidates: z.array(z.object({ finishReason: z.string().optional() })).optional(),
    })
    .safeParse(output).data;
  if (
    refusal?.promptFeedback?.blockReason ||
    refusal?.candidates?.some(({ finishReason }) =>
      ["SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII"].includes(finishReason ?? ""),
    )
  ) {
    throw new NarrationFragmentError(
      "text",
      "Google Gemini отклонил текст. Проверьте текст и инструкцию диктору.",
    );
  }
  const parsed = preview.safeParse(output);
  const part = parsed.data?.candidates[0]?.content.parts.find(
    ({ inlineData }) => inlineData,
  )?.inlineData;
  return readGeminiAudio(part?.data, part?.mimeType);
}

async function interactionSpeech(
  model: string,
  content: object[],
  speechConfig: object,
  transport: SpeechTransport,
) {
  const parts = await interactionOutput(
    {
      model,
      input: [{ type: "user_input", content }],
      response_format: { type: "audio" },
      generation_config: { speech_config: speechConfig },
    },
    transport,
    "Синтез речи",
  );
  const part = parts.findLast(
    (value) => z.object({ type: z.literal("audio") }).safeParse(value).success,
  );
  const audio = audioPart.safeParse(part).data;
  return readGeminiAudio(audio?.data, audio?.mime_type);
}

function directorPrompt(text: string, instructions?: string) {
  return instructions
    ? `Director's notes (do not read aloud):\n${instructions}\n\nTranscript:\n${text}`
    : text;
}

export async function geminiSpeech({
  text,
  voice,
  instructions,
  model,
  ...transport
}: SpeechInput) {
  const name = googleModelName(model);
  if (isPreview(name))
    return previewSpeech(
      name,
      directorPrompt(text, instructions),
      { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
      transport,
    );
  return interactionSpeech(
    name,
    [
      {
        type: "text",
        text,
        ...(instructions && { annotations: [{ type: "speech_metadata", style: instructions }] }),
      },
    ],
    [{ voice }],
    transport,
  );
}

export async function geminiDialogue(
  { speakers, lines }: NarrationDialogueSnapshot,
  model: string,
  transport: SpeechTransport,
) {
  const name = googleModelName(model);
  if (isPreview(name)) {
    const transcript = lines.map(({ speaker, text }) => `${speaker}: ${text}`).join("\n");
    const notes = lines.flatMap(({ speaker, instructions }, index) =>
      instructions ? [`Turn ${index + 1} (${speaker}): ${instructions}`] : [],
    );
    return previewSpeech(
      name,
      directorPrompt(transcript, notes.join("\n")),
      {
        multiSpeakerVoiceConfig: {
          speakerVoiceConfigs: speakers.map(({ id, voice }) => ({
            speaker: id,
            voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
          })),
        },
      },
      transport,
    );
  }
  return interactionSpeech(
    name,
    lines.map(({ speaker, text, instructions }) => ({
      type: "text",
      text,
      annotations: [
        { type: "speech_metadata", speaker, ...(instructions && { style: instructions }) },
      ],
    })),
    { speakers: speakers.map(({ id, voice }) => ({ speaker: id, voice })) },
    transport,
  );
}

export async function geminiTranscribe({
  audio,
  mimeType = "audio/wav",
  timestamps,
  ...transport
}: SpeechTransport & {
  audio: Uint8Array<ArrayBuffer>;
  mimeType?: "audio/wav" | "audio/mp3";
  timestamps: boolean;
}) {
  const parts = await interactionOutput(
    {
      model: "gemini-transcribe-1",
      input: [{ type: "audio", mime_type: mimeType, data: Buffer.from(audio).toString("base64") }],
      generation_config: {
        transcription_config: {
          mode: { type: "verbatim", ...(timestamps && { timestamp_granularities: ["word"] }) },
        },
      },
    },
    transport,
    "Распознавание записи",
  );
  const transcript = parts
    .map((value) => transcriptPart.safeParse(value))
    .flatMap(({ data }) => (data ? [data] : []));
  const text = transcript
    .map((part) => part.text)
    .join("\n")
    .trim();
  if (!text) throw new Error("Google Gemini не вернул распознанный текст.");
  if (!timestamps) return { text };
  const annotations = transcript.flatMap((part) => part.annotations ?? []);
  const words = annotations.flatMap((value) => {
    const { data } = wordAnnotation.safeParse(value);
    return data ? [{ word: data.text, start: data.start_offset, end: data.end_offset }] : [];
  });
  if (
    !words.length ||
    words.some(
      ({ start, end }, index) =>
        !Number.isFinite(end) || (index > 0 && start < words[index - 1]!.start),
    )
  )
    throw new Error("Google Gemini не вернул корректные временные метки слов.");
  return { text, words };
}
