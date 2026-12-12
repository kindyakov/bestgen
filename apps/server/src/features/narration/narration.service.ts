import { childEnvironment } from "../../../../../scripts/child-env";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { narrationCues, withNarration } from "@bestgen/hyperframes/editing";
import { logger } from "@bestgen/logging";
import { projectPath, writeProjectFile } from "../projects/project-files";
import { readBriefField } from "../video-brief/brief.service";
import { prepareNarrationWave } from "./narration-wave";
import {
  defaultSpeechVoice,
  speechProvider,
  speechProviderForSettings,
  type NarrationSettingsInput,
} from "./speech-provider";
import { resolveSpeechCues, speechWords } from "./speech-timing";

const log = logger("narration");
export async function synthesizeSpeech(
  text: string,
  fetcher: typeof fetch = fetch,
  settings?: Awaited<ReturnType<typeof speechProvider>>,
  signal?: AbortSignal,
) {
  const { adapter, token, model, voice } = settings ?? (await speechProvider());
  if (!token) throw new Error(`Укажите API-ключ ${adapter.name} в настройках озвучки.`);
  if (!voice) throw new Error("Укажите голос, который поддерживает выбранная модель.");
  return adapter.synthesize({ token, text, model, voice, signal, fetcher });
}

export async function checkNarrationSettings(
  { includeAudio, ...input }: NarrationSettingsInput & { includeAudio?: boolean },
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
) {
  const settings = await speechProviderForSettings(input);
  const audio = await synthesizeSpeech(
    "Проверка озвучки.",
    fetcher,
    settings,
    AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
  );
  const audioMime: "audio/wav" | "audio/mpeg" =
    audio.extension === "wav" ? "audio/wav" : "audio/mpeg";
  return {
    model: settings.model,
    voice: settings.voice,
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
  if (!bytes.length || bytes.length > 50 * 1024 * 1024)
    throw new Error("Выберите непустой WAV или MP3 размером до 50 МБ.");
  const filename = `assets/narration/${createHash("sha256").update(bytes).digest("hex")}.${extension}`;
  if (
    !(await Bun.file(projectPath(folder, filename)).exists()) &&
    !(await writeProjectFile(folder, filename, bytes))
  )
    throw new Error("Файл записи уже сохраняется.");
  return filename;
}

export async function createVoiceClips(
  folder: string,
  lines: readonly { id: string; text: string; model?: string; voice?: string }[],
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
) {
  const settings = await speechProvider();
  if (!settings.token)
    throw new Error(`Укажите API-ключ ${settings.adapter.name} в настройках озвучки.`);
  const results: (
    | { id: string; file: string; duration: number; model: string; voice: string }
    | { id: string; error: string }
  )[] = [];
  for (const line of lines) {
    const { id, text, model = settings.model } = line;
    const voice =
      line.voice ?? (model === settings.model ? settings.voice : defaultSpeechVoice(model));
    signal.throwIfAborted();
    try {
      const { bytes, duration, extension } = await synthesizeSpeech(
        text,
        fetcher,
        { ...settings, model, voice },
        signal,
      );
      signal.throwIfAborted();
      const file = await writeAudio(folder, bytes, extension);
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
}

async function saveComposition(folder: string, source: string, updated: string) {
  if (!(await writeProjectFile(folder, "index.html", updated, source)))
    throw new Error("Композиция изменилась во время подключения записи. Повторите операцию.");
}

export async function attachNarration(
  folder: string,
  bytes: Uint8Array,
  extension: "wav" | "mp3",
  requestedDuration?: number,
) {
  const source = await readFile(join(folder, "index.html"), "utf8");
  const filename = await writeAudio(folder, bytes, extension);
  const recordedDuration = await audioDuration(projectPath(folder, filename));
  const duration = requestedDuration ?? recordedDuration;
  await saveComposition(folder, source, withNarration(source, filename, duration));
}

const synthesizing = new Set<string>();

export async function createNarration(folder: string, requestedDuration?: number) {
  if (synthesizing.has(folder)) throw new Error("Озвучка проекта уже создаётся.");
  synthesizing.add(folder);
  try {
    await synthesizeNarration(folder, requestedDuration);
  } finally {
    synthesizing.delete(folder);
  }
}

async function synthesizeNarration(folder: string, requestedDuration?: number) {
  const initial = await readBriefField(folder, "narration");
  if (!initial.text.trim()) throw new Error("Сначала сохраните текст диктора.");
  const source = await readFile(join(folder, "index.html"), "utf8");
  const cues = narrationCues(source);
  const settings = await speechProvider();
  const audio = await synthesizeSpeech(initial.text, fetch, settings);
  const { bytes, duration } = await prepareNarrationWave(audio.bytes, requestedDuration);
  const cueStarts = cues.length
    ? resolveSpeechCues(cues, await speechWords(bytes, fetch, settings), duration)
    : new Map<string, number>();
  if ((await readBriefField(folder, "narration")).version !== initial.version)
    throw new Error("Текст диктора изменился во время синтеза. Повторите операцию.");
  if ((await readFile(join(folder, "index.html"), "utf8")) !== source)
    throw new Error("Композиция изменилась во время синтеза. Повторите операцию.");

  const filename = await writeAudio(folder, bytes, "wav");
  const updated = withNarration(source, filename, duration, { cueStarts });
  if (cues.length) {
    const timing = { duration, cues: [...cueStarts].map(([phrase, start]) => ({ phrase, start })) };
    if (
      !(await writeProjectFile(folder, `${filename}.timing.json`, JSON.stringify(timing, null, 2)))
    )
      throw new Error("Не удалось сохранить временные метки озвучки.");
  }
  await saveComposition(folder, source, updated);
  log.info({ duration, cues: cueStarts.size }, "speech.composition_ready");
}
