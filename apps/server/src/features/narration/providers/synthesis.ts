import { speechModelFor, speechProvider } from "./settings/studio";
import { effectiveSpeechSelection } from "./settings/variant";
type Settings = Awaited<ReturnType<typeof speechProvider>>;
type SynthesisInstructions = {
  instructions?: string;
  instructionField?: "speech_metadata.style" | "instructions";
};

export function ensureSynthesisAvailable({ adapter, token, voice }: Settings) {
  if (!token) throw new Error(`Укажите API-ключ ${adapter.name} в настройках озвучки.`);
  if (!voice) throw new Error("Укажите голос, который поддерживает выбранная модель.");
  return token;
}

export function synthesisInstructions(
  settings: Settings,
  { instructions } = effectiveSpeechSelection(settings),
) {
  const capabilities = speechModelFor(settings)?.capabilities;
  const parameters = capabilities?.parameters;
  const instructionField = parameters?.includes("speech_metadata.style")
    ? "speech_metadata.style"
    : parameters?.includes("instructions")
      ? "instructions"
      : undefined;
  return {
    instructions,
    instructionField: instructions ? instructionField : undefined,
    audioTags: capabilities?.audioTags,
    maxTextLength: capabilities?.maxTextLength,
  } satisfies SynthesisInstructions & { audioTags?: boolean; maxTextLength?: number };
}

export async function synthesizeSpeech(
  text: string,
  fetcher: typeof fetch = fetch,
  settings?: Settings,
  signal?: AbortSignal,
  snapshot?: SynthesisInstructions,
) {
  const resolved = settings ?? (await speechProvider());
  const { adapter, model, voice } = resolved;
  const token = ensureSynthesisAvailable(resolved);
  const { instructions, instructionField } = snapshot ?? synthesisInstructions(resolved);
  return adapter.synthesize({
    token,
    text,
    model,
    voice,
    instructions,
    instructionField,
    signal,
    fetcher,
  });
}
