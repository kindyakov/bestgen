import { speechModelFor, speechProvider } from "./speech-provider";
import { effectiveSpeechSelection } from "./variant-narration";

type Settings = Awaited<ReturnType<typeof speechProvider>>;

export function ensureSynthesisAvailable({ adapter, token, voice }: Settings) {
  if (!token) throw new Error(`Укажите API-ключ ${adapter.name} в настройках озвучки.`);
  if (!voice) throw new Error("Укажите голос, который поддерживает выбранная модель.");
  return token;
}

export async function synthesizeSpeech(
  text: string,
  fetcher: typeof fetch = fetch,
  settings?: Settings,
  signal?: AbortSignal,
) {
  const resolved = settings ?? (await speechProvider());
  const { adapter, model, voice } = resolved;
  const token = ensureSynthesisAvailable(resolved);
  const { instructions } = effectiveSpeechSelection(resolved);
  const parameters = speechModelFor(resolved)?.capabilities.parameters;
  const instructionField = parameters?.includes("speech_metadata.style")
    ? "speech_metadata.style"
    : parameters?.includes("instructions")
      ? "instructions"
      : undefined;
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
