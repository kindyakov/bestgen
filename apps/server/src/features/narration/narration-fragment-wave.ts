import { childEnvironment } from "@bestgen/child-env";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { NarrationFragmentError } from "./narration-fragment-error";
import type { FragmentAudio } from "./narration-fragment-store";

const sampleRate = 24_000;
const byteRate = sampleRate * 2;
const headerSize = 44;

function waveHeader(bytes: number) {
  if (bytes > 0xffffffff - 36) throw new Error("Запись превышает предел формата WAV.");
  const header = Buffer.alloc(headerSize);
  header.write("RIFF", 0);
  header.writeUInt32LE(bytes + 36, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(bytes, 40);
  return header;
}

async function nativePcm(source: FragmentAudio) {
  if (source.extension !== "wav" || source.size <= headerSize || source.size % 2 !== 0) return;
  const file = await open(source.path, "r");
  try {
    const expected = waveHeader(source.size - headerSize);
    const buffer = Buffer.alloc(headerSize);
    const { bytesRead } = await file.read(buffer, 0, headerSize, 0);
    if (bytesRead === headerSize && buffer.equals(expected)) {
      return createReadStream(source.path, { start: headerSize });
    }
  } finally {
    await file.close();
  }
}

function ffmpeg(options: string[], stdout: "pipe" | "ignore", signal?: AbortSignal) {
  const binary = process.env.BESTGEN_FFMPEG_DIR
    ? join(process.env.BESTGEN_FFMPEG_DIR, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg")
    : "ffmpeg";
  return Bun.spawn([binary, "-nostdin", "-v", "error", ...options], {
    env: childEnvironment(),
    stdin: "ignore",
    stdout,
    stderr: "ignore",
    signal,
  });
}

async function* pcm(source: FragmentAudio, signal?: AbortSignal) {
  const direct = await nativePcm(source);
  if (direct) {
    yield* direct;
    return;
  }
  const child = ffmpeg(
    ["-i", source.path, "-ac", "1", "-ar", String(sampleRate), "-f", "s16le", "pipe:1"],
    "pipe",
    signal,
  );
  try {
    for await (const chunk of child.stdout!) yield chunk;
    if ((await child.exited) !== 0) throw new Error("FFmpeg не смог прочитать фрагмент озвучки.");
  } finally {
    if (child.exitCode === null) child.kill();
    await child.exited;
  }
}

async function writeWave(path: string, sources: FragmentAudio[], signal?: AbortSignal) {
  const file = await open(path, "wx");
  let bytes = 0;
  try {
    await file.writeFile(waveHeader(0));
    for (const source of sources) {
      const start = bytes;
      for await (const chunk of pcm(source, signal)) {
        signal?.throwIfAborted();
        await file.writeFile(chunk);
        bytes += chunk.byteLength;
      }
      if (bytes === start || (bytes - start) % 2 !== 0)
        throw new Error("Фрагмент озвучки содержит неполную запись.");
    }
    const { bytesWritten } = await file.write(waveHeader(bytes), 0, headerSize, 0);
    if (bytesWritten !== headerSize) throw new Error("Не удалось записать заголовок WAV.");
    await file.sync();
    return bytes / byteRate;
  } finally {
    await file.close();
  }
}

async function fitWave(
  input: string,
  output: string,
  duration: number,
  target: number,
  signal?: AbortSignal,
) {
  const steps = Math.max(0, Math.ceil(Math.log2(duration / target)));
  const speed = (duration / target) ** (1 / Math.max(steps, 1));
  const filters = Array.from({ length: steps }, () => `atempo=${speed}`);
  const result = ffmpeg(
    ["-i", input, "-af", [...filters, "apad"].join(","), "-t", String(target), "-f", "wav", output],
    "ignore",
    signal,
  );
  if ((await result.exited) !== 0)
    throw new Error("FFmpeg не смог подогнать длительность озвучки.");
}

export async function assembleFragmentAudio({
  jobDirectory,
  sources,
  readyOnly,
  sourceOnly,
  requestedDuration,
  signal,
}: {
  jobDirectory: string;
  sources: FragmentAudio[];
  readyOnly?: boolean;
  sourceOnly?: boolean;
  requestedDuration?: number;
  signal?: AbortSignal;
}) {
  if (!sources.length) throw new NarrationFragmentError("local", "Нет готовых фрагментов озвучки.");
  const source = sources.length === 1 ? sources[0] : undefined;
  if (sourceOnly && source) return { ...source, source };
  signal?.throwIfAborted();
  const path = join(jobDirectory, readyOnly ? "preview.wav" : "assembly.wav");
  const temporary = `${path}.${randomUUID()}.tmp`;
  const fitted = temporary + ".fitted";
  try {
    await mkdir(jobDirectory, { recursive: true });
    let duration: number;
    if (source?.extension === "wav" && requestedDuration === undefined) {
      await copyFile(source.path, temporary);
      duration = source.duration;
    } else {
      duration = await writeWave(temporary, sources, signal);
    }
    signal?.throwIfAborted();
    if (requestedDuration !== undefined && requestedDuration !== duration) {
      await fitWave(temporary, fitted, duration, requestedDuration, signal);
      signal?.throwIfAborted();
      await rename(fitted, path);
      duration = requestedDuration;
    } else {
      await rename(temporary, path);
    }
    return { path, duration, ...(source && { source }) };
  } catch (error) {
    signal?.throwIfAborted();
    throw new NarrationFragmentError(
      "local",
      `Не удалось собрать озвучку из сохранённых фрагментов. Проверьте место на диске и FFmpeg, затем продолжите сборку. ${error instanceof Error && !("code" in error) ? error.message : ""}`.trim(),
    );
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
    await rm(fitted, { force: true }).catch(() => undefined);
  }
}
