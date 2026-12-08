import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { narrationCues, withNarration } from "@bestgen/hyperframes/editing";
import { errorKind, logger } from "@bestgen/logging";
import createClient from "openapi-fetch";
import { projectPath, writeProjectFile } from "../projects/project-files";
import { readBriefField } from "../video-brief/brief.service";
import { prepareNarrationWave } from "./narration-wave";
import { speechProvider } from "./speech-provider";
import { resolveSpeechCues, speechWords } from "./speech-timing";

const log = logger("narration");

type SpeechApi = {
  "/audio/speech": {
    post: {
      requestBody: {
        content: {
          "application/json": {
            model: string;
            input: string;
            voice: string;
            response_format: "mp3";
          };
        };
      };
      responses: {
        200: { content: { "audio/mpeg": ArrayBuffer } };
        400: { content: { "application/json": unknown } };
      };
    };
  };
};

export async function synthesizeSpeech(text: string, fetcher: typeof fetch = fetch) {
  const { name: provider, baseUrl, token, tokenName, defaultVoiceModel } = speechProvider();
  const model = process.env.BESTGEN_TTS_MODEL ?? defaultVoiceModel;
  if (!token) throw new Error(`Укажите ${tokenName} в окружении сервера.`);
  const client = createClient<SpeechApi>({
    baseUrl,
    headers: { Authorization: `Bearer ${token}` },
    fetch: fetcher,
  });
  const started = performance.now();
  const result = await client
    .POST("/audio/speech", {
      body: {
        model,
        voice:
          process.env.BESTGEN_TTS_VOICE ?? (model === "x-ai/grok-voice-tts-1.0" ? "eve" : "alloy"),
        input: text,
        response_format: "mp3",
      },
      parseAs: "arrayBuffer",
      signal: AbortSignal.timeout(90_000),
    })
    .catch((error: unknown) => {
      log.warn({ provider, errorType: errorKind(error) }, "speech.request_failed");
      throw error;
    });
  const fields = {
    provider,
    model,
    status: result.response.status,
    durationMs: Math.round(performance.now() - started),
  };
  if (!result.response.ok || !(result.data instanceof ArrayBuffer) || !result.data.byteLength) {
    log.warn(fields, "speech.rejected");
    throw new Error(`Провайдер озвучки вернул HTTP ${result.response.status}.`);
  }
  log.info({ ...fields, bytes: result.data.byteLength }, "speech.received");
  return new Uint8Array(result.data);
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
    { stdout: "pipe", stderr: "ignore" },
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
  const mp3 = await synthesizeSpeech(initial.text);
  const { bytes, duration } = await prepareNarrationWave(mp3, requestedDuration);
  const cueStarts = cues.length
    ? resolveSpeechCues(cues, await speechWords(bytes), duration)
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
