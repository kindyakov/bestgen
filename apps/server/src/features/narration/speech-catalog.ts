import { z } from "zod";
import { qwenFlash } from "./qwen-flash-voices";
import { geminiVoiceDescriptions, voiceDescription } from "./speech-voice-descriptions";

export type LegacyProvider = "routerai" | "polza";

const voiceOption = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string().optional(),
});
export const speechModelSchema = z.object({
  id: z.string(),
  label: z.string(),
  source: z.enum(["built-in", "api"]),
  voices: z.array(voiceOption),
  defaultVoice: z.string().optional(),
  capabilities: z.object({
    parameters: z.array(z.string()),
    maxTextLength: z.number().int().positive().optional(),
    instructions: z.boolean(),
    dialogue: z.boolean(),
    audioTags: z.boolean(),
    transcription: z.boolean(),
  }),
});
export type SpeechModel = z.infer<typeof speechModelSchema>;
type SpeechCapabilities = SpeechModel["capabilities"];
export const catalogStatusSchema = z.enum(["built-in", "available", "unavailable"]);

const legacyCapabilities: SpeechCapabilities = {
  parameters: ["voice"],
  instructions: false,
  dialogue: false,
  audioTags: false,
  transcription: true,
};
const geminiVoices = Object.keys(geminiVoiceDescriptions);

// RouterAI documents these options independently of the fields exposed by /models.
const routerGemini: Partial<SpeechCapabilities> = {
  parameters: ["voice", "response_format", "speech_metadata.style"],
  instructions: true,
  audioTags: true,
};
const routerGeminiDialogue: Partial<SpeechCapabilities> = {
  ...routerGemini,
  parameters: ["voice", "response_format", "speech_metadata.style", "speech_metadata.speakers"],
  dialogue: true,
};
const routerGeminiModels: [string, string, Partial<SpeechCapabilities>][] = [
  ["google/gemini-3.8-flash-tts", "Gemini 3.8 Flash TTS", routerGeminiDialogue],
  ["google/gemini-3.8-flash-lite-tts", "Gemini 3.8 Flash-Lite TTS", routerGemini],
  [
    "google/gemini-3.1-flash-tts-preview",
    "Gemini 3.1 Flash TTS Preview",
    { ...routerGeminiDialogue, audioTags: false },
  ],
];

function builtIn(
  id: string,
  label: string,
  voices: readonly string[],
  defaultVoice?: string,
  capabilities: Partial<SpeechCapabilities> = {},
): SpeechModel {
  return {
    id,
    label,
    source: "built-in",
    voices: voices.map((voice) => ({
      id: voice,
      label: voice,
      description: voiceDescription(id, voice),
    })),
    defaultVoice,
    capabilities: { ...legacyCapabilities, ...capabilities },
  };
}

export const builtInSpeechModels: Record<LegacyProvider, SpeechModel[]> = {
  routerai: [
    builtIn(
      "x-ai/grok-voice-tts-1.0",
      "Grok Voice TTS 1.0",
      ["eve", "ara", "rex", "sal", "leo"],
      "eve",
      {
        maxTextLength: 15_000,
        audioTags: true,
      },
    ),
    builtIn("qwen/qwen-audio-3.1-tts-flash", "Qwen Audio 3.1 TTS Flash", qwenFlash),
    ...routerGeminiModels.map(([id, label, capabilities]) =>
      builtIn(id, label, geminiVoices, "Kore", capabilities),
    ),
  ],
  polza: [
    builtIn(
      "openai/gpt-4o-mini-tts",
      "GPT-4o mini TTS",
      [
        "alloy",
        "ash",
        "ballad",
        "coral",
        "echo",
        "fable",
        "onyx",
        "nova",
        "sage",
        "shimmer",
        "verse",
        "marin",
        "cedar",
      ],
      "alloy",
      {
        parameters: ["voice", "response_format", "speed", "instructions"],
        maxTextLength: 4096,
        instructions: true,
      },
    ),
  ],
};

export const defaultGeminiSpeechModel = "gemini-3.8-flash-tts";
export const geminiSpeechModels = (
  [
    [defaultGeminiSpeechModel, "Gemini 3.8 Flash TTS"],
    ["gemini-3.8-flash-lite-tts", "Gemini 3.8 Flash-Lite TTS"],
    ["gemini-3.1-flash-tts-preview", "Gemini 3.1 Flash TTS Preview"],
    ["gemini-2.5-pro-preview-tts", "Gemini 2.5 Pro Preview TTS"],
  ] as const
).map(([id, label]) => {
  const structured = id.startsWith("gemini-3.8-");
  return builtIn(id, label, geminiVoices, "Kore", {
    parameters: ["voice", structured ? "speech_metadata.style" : "instructions"],
    instructions: true,
    dialogue: true,
    audioTags: structured || id.startsWith("gemini-3.1-"),
  });
});

const providerVoice = z.union([
  z
    .string()
    .trim()
    .min(1)
    .max(200)
    .transform((id) => ({ id, label: id })),
  z
    .object({
      id: z.string().trim().min(1).max(200),
      name: z.string().trim().min(1).max(200).optional(),
    })
    .transform(({ id, name }) => ({ id, label: name ?? id })),
]);

const providerModel = z.object({
  id: z.string().trim().min(1).max(200),
  name: z.string().trim().min(1).max(200).optional().catch(undefined),
  type: z.string().optional().catch(undefined),
  endpoints: z.array(z.string()).optional().catch(undefined),
  architecture: z
    .object({
      output_modalities: z.array(z.string()).optional(),
    })
    .optional()
    .catch(undefined),
  voices: z.array(z.unknown()).optional().catch(undefined),
  supported_parameters: z.array(z.string()).optional().catch(undefined),
  parameters: z
    .object({ max_input_chars: z.number().int().positive().optional() })
    .optional()
    .catch(undefined),
});
const providerCatalog = z.object({ data: z.array(z.unknown()) });

function isTtsModel(model: z.infer<typeof providerModel>, known: boolean) {
  if (model.endpoints?.some((path) => path.endsWith("/audio/speech"))) return true;
  if (model.type === "tts") return true;
  if (model.endpoints?.length || (model.type && model.type !== "audio")) return false;
  if (known) return true;
  // Some RouterAI entries expose output modality but omit their endpoint list.
  const output = model.architecture?.output_modalities;
  return output?.length === 1 && output[0] === "audio";
}

const routerCapabilities = new Map<string, Partial<SpeechCapabilities>>([
  ...routerGeminiModels.map(([id, _label, capabilities]) => [id, capabilities] as const),
  [
    "microsoft/mai-voice-2",
    { parameters: ["voice", "response_format", "speed", "style", "styledegree"] },
  ],
]);
const advertisedParameters: Record<LegacyProvider, readonly string[]> = {
  routerai: [
    "speed",
    "response_format",
    "speech_metadata.style",
    "speech_metadata.speakers",
    "speakers",
  ],
  polza: ["speed", "response_format", "instructions", "speakers"],
};
export type LiveSpeechCatalog = Map<string, SpeechModel>;

export function parseSpeechCatalog(
  value: unknown,
  provider: LegacyProvider,
  token: string,
): LiveSpeechCatalog | undefined {
  const parsed = providerCatalog.safeParse(value);
  if (!parsed.success) return undefined;
  const builtIns = new Map(builtInSpeechModels[provider].map((model) => [model.id, model]));
  const models = new Map<string, SpeechModel>();
  for (const entry of parsed.data.data) {
    const result = providerModel.safeParse(entry);
    if (!result.success) continue;
    const model = result.data;
    const label = model.name ?? model.id;
    if (model.id.includes(token) || label.includes(token)) continue;
    const builtIn = builtIns.get(model.id);
    const documented = provider === "routerai" ? routerCapabilities.get(model.id) : undefined;
    if (!isTtsModel(model, Boolean(builtIn || documented))) continue;
    const capabilities = { ...(builtIn?.capabilities ?? legacyCapabilities), ...documented };
    const parameters = documented?.parameters ?? [
      ...new Set([
        ...capabilities.parameters,
        ...advertisedParameters[provider].filter((name) =>
          model.supported_parameters?.includes(name),
        ),
      ]),
    ];
    const voices = (model.voices ?? []).flatMap((raw) => {
      const voice = providerVoice.safeParse(raw);
      return voice.success && !voice.data.id.includes(token) && !voice.data.label.includes(token)
        ? [{ ...voice.data, description: voiceDescription(model.id, voice.data.id) }]
        : [];
    });
    models.set(model.id, {
      id: model.id,
      label,
      source: "api",
      voices: voices.length
        ? [...new Map(voices.map((voice) => [voice.id, voice])).values()]
        : (builtIn?.voices ?? []),
      defaultVoice: builtIn?.defaultVoice,
      capabilities: {
        ...capabilities,
        parameters,
        instructions:
          capabilities.instructions ||
          parameters.includes("instructions") ||
          parameters.includes("speech_metadata.style"),
        dialogue:
          capabilities.dialogue ||
          parameters.includes("speakers") ||
          parameters.includes("speech_metadata.speakers"),
        maxTextLength: model.parameters?.max_input_chars ?? capabilities.maxTextLength,
      },
    });
  }
  return models;
}

export function describeSpeechCatalog(
  builtIn: readonly SpeechModel[],
  model: string,
  voice: string,
  refreshed?: { live?: LiveSpeechCatalog },
) {
  const live = refreshed?.live;
  const catalogStatus = live ? "available" : refreshed ? "unavailable" : "built-in";
  const models = new Map(builtIn.map((entry) => [entry.id, entry]));
  for (const [id, entry] of live ?? []) models.set(id, entry);
  const modelOptions = [...models.values()];
  const replacementModel = live && !live.has(model) ? live.keys().next().value : undefined;
  const liveVoices = live?.get(model)?.voices;
  const builtInVoices = builtIn.find((entry) => entry.id === model)?.voices;
  const replacementVoice =
    voice &&
    liveVoices?.length &&
    liveVoices !== builtInVoices &&
    !liveVoices.some((entry) => entry.id === voice)
      ? liveVoices[0]?.id
      : undefined;
  return { catalogStatus, models: modelOptions, replacementModel, replacementVoice } as const;
}
