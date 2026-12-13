import { childEnvironment } from "@bestgen/child-env";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { narrationCues, narrationMedia, withNarration } from "@bestgen/hyperframes/editing";
import { logger } from "@bestgen/logging";
import { applyFiles, type TurnFile } from "../agent-turns/turn-files";
import { projectPath, writeProjectFile } from "../projects/project-files";
import { readBriefField } from "../video-brief/brief.service";
import { geminiTranscribe } from "./gemini-speech";
import {
  clearPendingNarration,
  digest,
  loadPendingNarration,
  narrationRecordingLimit,
  pendingMessage,
  savedNarration,
  savePendingNarration,
  type PendingNarration,
} from "./narration-pending";
import { prepareNarrationWave } from "./narration-wave";
import {
  defaultSpeechVoice,
  speechProvider,
  speechProviderForSettings,
  speechModelFor,
  type NarrationSettingsInput,
} from "./speech-provider";
import { resolveSpeechCues, speechWords } from "./speech-timing";
import {
  effectiveSpeechSelection,
  narrationRecording,
  variantSpeechProvider,
} from "./variant-narration";

const log = logger("narration");
export async function synthesizeSpeech(
  text: string,
  fetcher: typeof fetch = fetch,
  settings?: Awaited<ReturnType<typeof speechProvider>>,
  signal?: AbortSignal,
) {
  const resolved = settings ?? (await speechProvider());
  const { adapter, token, model, voice } = resolved;
  if (!token) throw new Error(`Укажите API-ключ ${adapter.name} в настройках озвучки.`);
  if (!voice) throw new Error("Укажите голос, который поддерживает выбранная модель.");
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
  const settings = await variantSpeechProvider(variantFolder);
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
        { ...settings, model, voice, instructions: line.instructions ?? settings.instructions },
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
  await saveComposition(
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

const synthesizing = new Set<string>();

async function withNarrationOperation<T>(folder: string, operation: () => Promise<T>) {
  if (synthesizing.has(folder)) throw new Error("Озвучка проекта уже создаётся.");
  synthesizing.add(folder);
  try {
    return await operation();
  } finally {
    synthesizing.delete(folder);
  }
}

type NarrationDraft = {
  variantFolder: string;
  originalSource: string;
  originalTextVersion: string;
  changes: TurnFile[];
};

export function createNarration(
  folder: string,
  requestedDuration?: number,
  signal?: AbortSignal,
  draft?: NarrationDraft,
) {
  return withNarrationOperation(draft?.variantFolder ?? folder, () =>
    synthesizeNarration(folder, requestedDuration, signal, draft),
  );
}

async function readComposition(folder: string) {
  return readFile(join(folder, "index.html"), "utf8");
}

async function synthesizeNarration(
  folder: string,
  requestedDuration?: number,
  signal?: AbortSignal,
  draft?: NarrationDraft,
) {
  const initial = await readBriefField(folder, "narration");
  if (!initial.text.trim()) throw new Error("Сначала сохраните текст диктора.");
  const source = await readComposition(folder);
  const cues = narrationCues(source);
  const settings = await variantSpeechProvider(draft?.variantFolder ?? folder);
  const recordedSettings = effectiveSpeechSelection(settings);
  const audio = await synthesizeSpeech(initial.text, fetch, settings, signal);
  const { bytes, duration } =
    settings.id === "gemini" && requestedDuration === undefined
      ? audio
      : await prepareNarrationWave(audio.bytes, requestedDuration);
  if (cues.length && settings.id === "gemini") {
    const variantFolder = draft?.variantFolder ?? folder;
    const filename = await writeAudio(variantFolder, bytes, "wav");
    const pending: PendingNarration = {
      file: filename,
      duration,
      textVersion: draft?.originalTextVersion ?? initial.version,
      sourceDigest: digest(draft?.originalSource ?? source),
      message: pendingMessage,
      settings: recordedSettings,
      draft: draft && {
        source,
        changes: draft.changes.filter(({ path }) => path !== "index.html" && path !== filename),
      },
    };
    await savePendingNarration(variantFolder, pending);
    if (draft) await writeAudio(folder, bytes, "wav");
    await syncPendingNarration(variantFolder, source, pending, bytes, settings, {
      signal,
      publish: async (updated) => {
        await ensureNarrationInputs(folder, source, initial.version);
        await saveComposition(folder, source, updated);
      },
      timingFolder: folder,
    });
    if (draft) return filename;
    await clearPendingNarration(folder).catch(() => undefined);
    return undefined;
  }
  const cueStarts = cues.length
    ? resolveSpeechCues(cues, await speechWords(bytes, fetch, settings, signal), duration)
    : new Map<string, number>();
  const filename = await writeAudio(folder, bytes, "wav");
  const timing = cues.length && (await writeTiming(folder, filename, duration, cueStarts, false));
  await ensureNarrationInputs(folder, source, initial.version);
  await saveComposition(
    folder,
    source,
    withNarration(
      source,
      filename,
      duration,
      {
        cueStarts,
        file: timing || undefined,
      },
      narrationRecording(filename, duration, recordedSettings),
    ),
  );
  if (!draft) await clearPendingNarration(folder).catch(() => undefined);
  log.info({ duration, cues: cueStarts.size }, "speech.composition_ready");
  return undefined;
}

async function ensureNarrationInputs(folder: string, source: string, version: string) {
  if ((await readBriefField(folder, "narration")).version !== version)
    throw new Error("Текст диктора изменился во время озвучки.");
  if ((await readComposition(folder)) !== source)
    throw new Error("Композиция изменилась во время озвучки.");
}

async function writeTiming(
  folder: string,
  audio: string,
  duration: number,
  starts: ReadonlyMap<string, number>,
  versioned: boolean,
) {
  const timing = JSON.stringify(
    { duration, cues: [...starts].map(([phrase, start]) => ({ phrase, start })) },
    null,
    2,
  );
  const name = versioned ? `${audio}.${digest(timing)}.timing.json` : `${audio}.timing.json`;
  if (!(await writeProjectFile(folder, name, timing)))
    throw new Error("Не удалось сохранить временные метки озвучки.");
  return name;
}

async function syncPendingNarration(
  folder: string,
  source: string,
  pending: PendingNarration,
  bytes: Uint8Array<ArrayBuffer>,
  settings: Awaited<ReturnType<typeof speechProvider>>,
  {
    signal,
    publish,
    timingFolder = folder,
  }: { signal?: AbortSignal; publish: (updated: string) => Promise<void>; timingFolder?: string },
) {
  try {
    const cues = narrationCues(source);
    const cueStarts = pending.cueStarts
      ? new Map(pending.cueStarts)
      : resolveSpeechCues(
          cues,
          await speechWords(bytes, fetch, settings, signal),
          pending.duration,
        );
    pending = { ...pending, cueStarts: [...cueStarts] };
    const file = await writeTiming(timingFolder, pending.file, pending.duration, cueStarts, true);
    const updated = withNarration(
      source,
      pending.file,
      pending.duration,
      { cueStarts, file },
      narrationRecording(pending.file, pending.duration, pending.settings),
    );
    await savePendingNarration(folder, { ...pending, publishedDigest: digest(updated) });
    await publish(updated);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Не удалось получить временные метки.";
    const message = `${pendingMessage} ${reason}`;
    await savePendingNarration(folder, { ...pending, message }).catch(() => undefined);
    throw new Error(message, { cause: error });
  }
}

export function retryNarrationTiming(folder: string, signal?: AbortSignal) {
  return withNarrationOperation(folder, async () => {
    const source = await readComposition(folder);
    const pending = await loadPendingNarration(folder, source);
    if (!pending) throw new Error("Нет записи, ожидающей синхронизации.");
    if (pending.sourceDigest !== digest(source))
      throw new Error(
        "Композиция изменилась после синтеза. Сохранённая запись доступна для прослушивания.",
      );
    await ensureNarrationInputs(folder, source, pending.textVersion);
    const bytes = await savedNarration(folder, pending.file);
    if (`assets/narration/${digest(bytes)}.wav` !== pending.file)
      throw new Error("Сохранённый WAV изменился после синтеза.");
    const settings = await speechProvider("gemini");
    await syncPendingNarration(folder, pending.draft?.source ?? source, pending, bytes, settings, {
      signal,
      publish: async (updated) => {
        await ensureNarrationInputs(folder, source, pending.textVersion);
        if (!pending.draft) {
          await saveComposition(folder, source, updated);
          return;
        }
        const index = {
          path: "index.html",
          before: Buffer.from(source).toString("base64"),
          after: Buffer.from(updated).toString("base64"),
        };
        const conflicts = await applyFiles(folder, [...pending.draft.changes, index], "apply");
        if (conflicts.length)
          throw new Error(`Проект изменился во время синхронизации: ${conflicts.join(", ")}.`);
      },
    });
    await clearPendingNarration(folder).catch(() => undefined);
  });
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
