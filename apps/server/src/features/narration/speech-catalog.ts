import { z } from "zod";
import { qwenFlash } from "./qwen-flash-voices";

type LegacyProvider = "routerai" | "polza";

const voiceOption = z.object({ id: z.string(), label: z.string() });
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
    voices: voices.map((voice) => ({ id: voice, label: voice })),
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
      { maxTextLength: 4096 },
    ),
  ],
};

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

function isTtsModel(model: z.infer<typeof providerModel>, builtInModels: Map<string, SpeechModel>) {
  if (model.endpoints?.some((path) => path.endsWith("/audio/speech"))) return true;
  if (model.type === "tts") return true;
  if (model.endpoints?.length || (model.type && model.type !== "audio")) return false;
  if (builtInModels.has(model.id)) return true;
  // Some RouterAI entries expose output modality but omit their endpoint list.
  const output = model.architecture?.output_modalities;
  return output?.length === 1 && output[0] === "audio";
}

const advertisedParameters = ["speed", "response_format"];
export type LiveSpeechCatalog = Map<string, SpeechModel>;

export function parseSpeechCatalog(
  value: unknown,
  builtInModels: readonly SpeechModel[],
  token: string,
): LiveSpeechCatalog | undefined {
  const parsed = providerCatalog.safeParse(value);
  if (!parsed.success) return undefined;
  const builtIns = new Map(builtInModels.map((model) => [model.id, model]));
  const models = new Map<string, SpeechModel>();
  for (const entry of parsed.data.data) {
    const result = providerModel.safeParse(entry);
    if (!result.success) continue;
    const model = result.data;
    const label = model.name ?? model.id;
    if (model.id.includes(token) || label.includes(token)) continue;
    if (!isTtsModel(model, builtIns)) continue;
    const builtIn = builtIns.get(model.id);
    const capabilities = builtIn?.capabilities ?? legacyCapabilities;
    const voices = (model.voices ?? []).flatMap((raw) => {
      const voice = providerVoice.safeParse(raw);
      return voice.success && !voice.data.id.includes(token) && !voice.data.label.includes(token)
        ? [voice.data]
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
        parameters: [
          ...capabilities.parameters,
          ...advertisedParameters.filter((name) => model.supported_parameters?.includes(name)),
        ],
        maxTextLength: model.parameters?.max_input_chars ?? builtIn?.capabilities.maxTextLength,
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
