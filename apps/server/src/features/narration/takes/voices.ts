import { planNarrationDialogue } from "../fragments/dialogue";
import { voiceDialogueInput, type VoiceDialogueInput } from "../fragments/dialogue-contract";
import { createNarrationClip, createPlannedNarrationClip } from "../jobs/clip";
import { defaultSpeechVoice, speechModelFor } from "../providers/settings/studio";
import { narrationPronunciation } from "../persistence/pronunciation";
import { requireNarrationLock, trackNarrationStorage } from "../persistence/variant";
import { effectiveSpeechSelection, variantSpeechProvider } from "../providers/settings/variant";

export async function createVoiceClips(
  folder: string,
  lines: readonly {
    id: string;
    text: string;
    model?: string;
    voice?: string;
    instructions?: string;
  }[],
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
  variantFolder = folder,
  settingsFolder = variantFolder,
) {
  const lock = requireNarrationLock(variantFolder);
  try {
    const [settings, pronunciation] = await Promise.all([
      variantSpeechProvider(settingsFolder),
      narrationPronunciation(settingsFolder),
    ]);
    trackNarrationStorage(lock);
    const results: (
      | { id: string; file: string; duration: number; model: string; voice: string }
      | { id: string; error: string }
    )[] = [];
    for (const line of lines) {
      const { id, text, model = settings.model } = line;
      const voice =
        line.voice ?? (model === settings.model ? settings.voice : defaultSpeechVoice(model));
      const selected = {
        ...settings,
        model,
        voice,
        instructions: line.instructions ?? settings.instructions,
      };
      signal.throwIfAborted();
      try {
        const { file, duration } = await createNarrationClip({
          folder,
          variant: variantFolder,
          lock,
          text,
          settings: selected,
          pronunciation,
          signal,
          fetcher,
        });
        results.push({ id, file, duration, model, voice });
      } catch (error) {
        signal.throwIfAborted();
        results.push({
          id,
          error: error instanceof Error ? error.message : "Не удалось озвучить реплику.",
        });
      }
    }
    return results;
  } finally {
    lock.unlock();
  }
}

export async function createVoiceDialogue(
  folder: string,
  input: VoiceDialogueInput,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
  variantFolder = folder,
  settingsFolder = variantFolder,
) {
  const dialogue = voiceDialogueInput.parse(input);
  signal.throwIfAborted();
  const lock = requireNarrationLock(variantFolder);
  try {
    const [saved, pronunciation] = await Promise.all([
      variantSpeechProvider(settingsFolder),
      narrationPronunciation(settingsFolder),
    ]);
    const requestedModel = dialogue.model ?? saved.model;
    const model = saved.id === "gemini" ? requestedModel.replace(/^models\//, "") : requestedModel;
    const settings = {
      ...saved,
      model,
      voice: dialogue.speakers[0].voice,
      instructions: dialogue.instructions ?? saved.instructions,
    };
    const modelInfo = speechModelFor(settings);
    if (!modelInfo?.capabilities.dialogue)
      throw new Error(
        saved.id === "gemini"
          ? "Выберите модель Google Gemini с поддержкой диалога."
          : "Для диалога одним запросом выберите Google Gemini в параметрах озвучки.",
      );
    if (dialogue.speakers.some(({ voice }) => !modelInfo.voices.some(({ id }) => id === voice)))
      throw new Error("Выберите встроенные голоса из каталога модели Google Gemini.");
    const selection = effectiveSpeechSelection(settings);
    const plan = planNarrationDialogue(
      dialogue,
      selection,
      pronunciation,
      modelInfo.capabilities.audioTags,
    );
    signal.throwIfAborted();
    trackNarrationStorage(lock);
    const { file, duration, takes } = await createPlannedNarrationClip({
      folder,
      variant: variantFolder,
      lock,
      text: plan.fragments[0]!.text,
      selection,
      plan,
      signal,
      fetcher,
    });
    return {
      id: dialogue.id,
      file,
      duration,
      provider: "gemini" as const,
      model,
      speakers: dialogue.speakers,
      take: takes[0]!,
    };
  } finally {
    lock.unlock();
  }
}
