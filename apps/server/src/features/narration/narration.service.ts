import { childEnvironment } from "@bestgen/child-env";
import { join } from "node:path";
import { narrationMedia, withNarration } from "@bestgen/hyperframes/editing";
import { projectPath, writeProjectFile } from "../projects/project-files";
import { geminiTranscribe } from "./gemini-speech";
import {
  inspectNarrationFragments,
  planNarrationFragments,
  runNarrationFragments,
} from "./narration-fragments";
import {
  digest,
  loadPendingNarration,
  narrationRecordingLimit,
  savedNarration,
} from "./narration-pending";
import {
  defaultSpeechVoice,
  speechProvider,
  speechProviderForSettings,
  type NarrationSettingsInput,
} from "./speech-provider";
import {
  narrationPronunciation,
  requireNarrationLock,
  trackNarrationStorage,
} from "./narration-storage";
import { ensureSynthesisAvailable, synthesizeSpeech } from "./speech-synthesis";
import {
  effectiveSpeechSelection,
  narrationRecording,
  variantSpeechProvider,
} from "./variant-narration";

import {
  publishCompositionAudio,
  readComposition,
  stageNarrationAudio,
} from "./narration-publication";

export { retryNarrationTiming } from "./narration-publication";
export { createNarration } from "./narration-jobs";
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
) {
  const lock = requireNarrationLock(variantFolder);
  try {
    const [settings, pronunciation] = await Promise.all([
      variantSpeechProvider(variantFolder),
      narrationPronunciation(variantFolder),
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
        const plan = planNarrationFragments({
          ...effectiveSpeechSelection(selected),
          text,
          pronunciation,
        });
        const options = {
          takesDirectory: lock.takesDirectory,
          variantId: lock.variantId,
          jobDirectory: join(lock.root, "clips", plan.hash),
          plan,
        };
        const { ready, total } = await inspectNarrationFragments(options);
        if (ready < total) ensureSynthesisAvailable(selected);
        const audio = await runNarrationFragments({
          ...options,
          sourceOnly: true,
          signal,
          synthesize: ({ synthesisText }, requestSignal) =>
            synthesizeSpeech(synthesisText, fetcher, selected, requestSignal),
        });
        signal.throwIfAborted();
        const file = await stageNarrationAudio(
          folder,
          audio.path,
          audio.source?.extension ?? "wav",
        );
        results.push({ id, file, duration: audio.duration, model, voice });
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
  const settings = await variantSpeechProvider(folder);
  return { pending, source, settings };
}

export async function pendingNarration(folder: string) {
  const { pending, source, settings } = await narrationForTranscription(folder);
  const canTranscribe = Boolean(settings.id === "gemini" && settings.token && source);
  return {
    pending: pending && {
      file: pending.file,
      duration: pending.duration,
      message: pending.message,
    },
    canTranscribe,
    source,
  };
}

export async function transcribeNarration(
  folder: string,
  mode: "text" | "words",
  signal: AbortSignal,
) {
  const { source, settings } = await narrationForTranscription(folder);
  if (settings.id !== "gemini" || !settings.token)
    throw new Error("Подключите Google Gemini в настройках озвучки.");
  if (!source) throw new Error("Сначала создайте или импортируйте озвучку.");
  return geminiTranscribe({
    audio: await savedNarration(folder, source),
    mimeType: /\.mp3$/i.test(source) ? "audio/mp3" : "audio/wav",
    timestamps: mode === "words",
    token: settings.token,
    fetcher: fetch,
    signal,
  });
}
