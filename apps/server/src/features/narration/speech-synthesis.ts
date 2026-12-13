import { speechModelFor, speechProvider } from "./speech-provider";
import { effectiveSpeechSelection } from "./variant-narration";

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

export function synthesisInstructions(settings: Settings): SynthesisInstructions {
  const { instructions } = effectiveSpeechSelection(settings);
  const parameters = speechModelFor(settings)?.capabilities.parameters;
  const instructionField = parameters?.includes("speech_metadata.style")
    ? "speech_metadata.style"
    : parameters?.includes("instructions")
      ? "instructions"
      : undefined;
  return { instructions, instructionField: instructions ? instructionField : undefined };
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
