import { childEnvironment } from "@bestgen/child-env";
import { join } from "node:path";
import { narrationMedia, withNarration } from "@bestgen/hyperframes/editing";
import { projectPath, writeProjectFile } from "../projects/project-files";
import { readBriefField } from "../video-brief/brief.service";
import {
  planNarrationDialogue,
  voiceDialogueInput,
  type VoiceDialogueInput,
} from "./narration-dialogue-plan";
import {
  createNarrationClip,
  createPlannedNarrationClip,
  publishedNarrationParts,
  publishedNarrationWords,
} from "./narration-jobs";
import {
  digest,
  loadPendingNarration,
  narrationRecordingLimit,
  savedNarrationPath,
} from "./narration-pending";
import { narrationScript, spokenNarrationText } from "./narration-script";
import { narrationDiscrepancies } from "./narration-text-check";
import { readSpeechWords, recognizeSpeechWords, storeSpeechWords } from "./narration-word-cache";
import {
  defaultSpeechVoice,
  speechModelFor,
  speechProvider,
  speechProviderForSettings,
  type NarrationSettingsInput,
} from "./speech-provider";
import {
  narrationPronunciation,
  requireNarrationLock,
  trackNarrationStorage,
} from "./narration-storage";
import { synthesizeSpeech } from "./speech-synthesis";
import {
  effectiveSpeechSelection,
  narrationRecording,
  recordingSpeechSelection,
  variantSpeechProvider,
} from "./variant-narration";

import { publishCompositionAudio, readComposition } from "./narration-publication";

export { createNarration, retryNarrationTiming } from "./narration-jobs";
export { voiceDialogueInput } from "./narration-dialogue-plan";
export { synthesizeSpeech } from "./speech-synthesis";

export async function checkNarrationSettings(
  { includeAudio, ...input }: NarrationSettingsInput & { includeAudio?: boolean },
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<{
  model: string;
  voice: string;
  verification?: "connection" | "synthesis";
  audioBase64?: string;
  audioMime?: "audio/wav" | "audio/mpeg";
}> {
  const settings = await speechProviderForSettings(input);
  const { adapter, token, model, voice } = settings;
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
  if (!includeAudio && adapter.checkConnection) {
    if (!token) throw new Error(`Укажите API-ключ ${adapter.name} в настройках озвучки.`);
    await adapter.checkConnection(model, { token, fetcher, signal: timeout });
    return { model, voice, verification: "connection" as const };
  }
  const audio = await synthesizeSpeech("Проверка озвучки.", fetcher, settings, timeout);
  const audioMime: "audio/wav" | "audio/mpeg" =
    audio.extension === "wav" ? "audio/wav" : "audio/mpeg";
  return {
    model: settings.model,
    voice: settings.voice,
    ...(adapter.checkConnection && { verification: "synthesis" as const }),
    ...(includeAudio && {
      audioBase64: Buffer.from(audio.bytes).toString("base64"),
      audioMime,
    }),
  };
}

export async function audioDuration(path: string) {
  const ffprobe = process.env.BESTGEN_FFMPEG_DIR
    ? join(process.env.BESTGEN_FFMPEG_DIR, process.platform === "win32" ? "ffprobe.exe" : "ffprobe")
    : "ffprobe";
  const child = Bun.spawn(
    [
      ffprobe,
      "-v",
      "error",
      "-select_streams",
      "a:0",
      "-show_entries",
      "stream=codec_type:format=duration",
      "-of",
      "json",
      path,
    ],
    { env: childEnvironment(), stdout: "pipe", stderr: "ignore" },
  );
  const [code, output] = await Promise.all([child.exited, new Response(child.stdout).text()]);
  if (code) throw new Error("Запись не распознана как аудио.");
  const probe = JSON.parse(output);
  const duration = Number(probe.format?.duration);
  if (!probe.streams?.length || !Number.isFinite(duration) || duration <= 0)
    throw new Error("Не удалось определить длительность аудиозаписи.");
  return duration;
}

async function writeAudio(folder: string, bytes: Uint8Array, extension: "wav" | "mp3") {
  if (!bytes.length || bytes.length > narrationRecordingLimit)
    throw new Error("Выберите непустой WAV или MP3 размером до 50 МБ.");
  const filename = `assets/narration/${digest(bytes)}.${extension}`;
  if (
    !(await Bun.file(projectPath(folder, filename)).exists()) &&
    !(await writeProjectFile(folder, filename, bytes))
  )
    throw new Error("Файл записи уже сохраняется.");
  return filename;
}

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
    if (saved.id !== "gemini")
      throw new Error("Для диалога одним запросом выберите Google Gemini в параметрах озвучки.");
    const model = (dialogue.model ?? saved.model).replace(/^models\//, "");
    const settings = {
      ...saved,
      model,
      voice: dialogue.speakers[0].voice,
      instructions: dialogue.instructions ?? saved.instructions,
    };
    const modelInfo = speechModelFor(settings);
    if (!modelInfo?.capabilities.dialogue)
      throw new Error("Выберите модель Google Gemini с поддержкой диалога.");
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

export async function attachNarration(
  folder: string,
  bytes: Uint8Array,
  extension: "wav" | "mp3",
  requestedDuration?: number,
) {
  const source = await readComposition(folder);
  const filename = await writeAudio(folder, bytes, extension);
  const recordedDuration = await audioDuration(projectPath(folder, filename));
  const duration = requestedDuration ?? recordedDuration;
  await publishCompositionAudio(
    folder,
    source,
    withNarration(
      source,
      filename,
      duration,
      undefined,
      narrationRecording(filename, recordedDuration),
    ),
  );
}

async function narrationForTranscription(folder: string) {
  const composition = await readComposition(folder);
  const pending = await loadPendingNarration(folder, composition);
  const active = narrationMedia(composition);
  const source =
    active && /^assets\/narration\/[\w.-]+\.(wav|mp3)$/i.test(active) ? active : pending?.file;
  const selection = source === active ? recordingSpeechSelection(composition) : pending?.settings;
  const settings = selection
    ? await speechProvider(selection.provider, selection)
    : await variantSpeechProvider(folder);
  return {
    pending,
    source,
    settings,
    composition,
    selectedPending: source === active ? null : pending,
  };
}

export async function pendingNarration(folder: string, variant = folder) {
  const { pending, source, settings, composition, selectedPending } =
    await narrationForTranscription(folder);
  const path = source && (await savedNarrationPath(folder, source).catch(() => undefined));
  const canTranscribe = Boolean(settings.token && path);
  return {
    pending: pending && {
      file: pending.file,
      duration: pending.duration,
      message: pending.message,
      jobId: pending.jobId,
    },
    canTranscribe,
    hasTranscript: Boolean(
      path &&
      ((await readSpeechWords(path)) ??
        (await publishedNarrationWords(variant, composition, false, undefined, selectedPending))),
    ),
    source,
  };
}

export async function transcribeNarration(
  folder: string,
  mode: "text" | "words",
  allowRecognition: boolean,
  signal: AbortSignal,
  variant = folder,
) {
  const { unlock } = requireNarrationLock(variant);
  try {
    const { source, settings, composition, selectedPending } =
      await narrationForTranscription(folder);
    if (!source) throw new Error("Сначала создайте или импортируйте озвучку.");
    const path = await savedNarrationPath(folder, source);
    let words = await readSpeechWords(path);
    if (!words) {
      const assembled = await publishedNarrationWords(
        variant,
        composition,
        allowRecognition,
        signal,
        selectedPending,
      );
      if (assembled) {
        words = await storeSpeechWords(path, assembled);
      } else {
        if (!allowRecognition) throw new Error("Распознавание записи может расходовать квоту.");
        const { token, adapter } = settings;
        if (!token) throw new Error(`Укажите API-ключ ${adapter.name} в настройках озвучки.`);
        words = await recognizeSpeechWords(path, (audio) =>
          adapter.transcribe({
            audio,
            extension: /\.mp3$/i.test(path) ? "mp3" : "wav",
            token,
            fetcher: fetch,
            signal,
          }),
        );
      }
    }
    const text = words.map(({ word }) => word).join(" ");
    if (mode === "text") return { text };
    const parts = (await publishedNarrationParts(variant, composition)) ?? [
      {
        text: spokenNarrationText(
          narrationScript((await readBriefField(folder, "narration")).text).text,
        ),
      },
    ];
    return { text, words, discrepancies: narrationDiscrepancies(parts, words) };
  } finally {
    unlock();
  }
}
