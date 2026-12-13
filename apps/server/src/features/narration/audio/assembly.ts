import { childEnvironment } from "@bestgen/child-env";
import { mkdir, mkdtemp, open, readdir, rename, rm, stat, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import type { AssemblyTiming } from "../timing/assembly";
import { NarrationFragmentError } from "../providers/request-error";
import type { FragmentAudio } from "../persistence/takes";

const scratchPrefix = "assembly-";

export async function removeAssemblyScratch(jobDirectory: string) {
  const entries = await readdir(jobDirectory, { withFileTypes: true });
  for (const entry of entries) {
    if (
      entry.isDirectory() &&
      entry.name.startsWith(scratchPrefix) &&
      /^[a-z0-9]{6}$/i.test(entry.name.slice(scratchPrefix.length))
    ) {
      await rm(join(jobDirectory, entry.name), { recursive: true, force: true });
    }
  }
}
const sampleRate = 24_000;
const byteRate = sampleRate * 2;
const headerSize = 44;
const blockSize = 48_000;
const automaticSpeedLimit = 1.15;

export type FragmentPause = { at: number; duration: number; resumeAt?: number };
type AssemblySource = FragmentAudio & { pauses?: FragmentPause[] };
type PcmFile = { path: string; offset: number; samples: number };
type AudioRange = { start: number; end: number; pause: number };
type Fragment = { pcm: PcmFile; ranges: AudioRange[]; level?: PcmLevel };
type PcmLevel = { first: number; last: number; gain: number };
type DurationFit = { requiredSpeed: number; limit: number; targetDuration: number };
type AssemblyResult = {
  path: string;
  duration: number;
  source?: FragmentAudio;
  fit?: DurationFit;
  timing?: AssemblyTiming[];
};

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
      return { path: source.path, offset: headerSize, samples: (source.size - headerSize) / 2 };
    }
  } finally {
    await file.close();
  }
}

function ffmpeg(options: string[], signal?: AbortSignal) {
  const binary = process.env.BESTGEN_FFMPEG_DIR
    ? join(process.env.BESTGEN_FFMPEG_DIR, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg")
    : "ffmpeg";
  return Bun.spawn([binary, "-nostdin", "-v", "error", "-y", ...options], {
    env: childEnvironment(),
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
    signal,
  });
}

async function preparePcm(source: FragmentAudio, scratch: string, signal?: AbortSignal) {
  const direct = await nativePcm(source);
  if (direct) return direct;
  const child = ffmpeg(
    ["-i", source.path, "-ac", "1", "-ar", String(sampleRate), "-f", "s16le", scratch],
    signal,
  );
  if ((await child.exited) !== 0) throw new Error("FFmpeg не смог прочитать фрагмент озвучки.");
  const { size } = await stat(scratch);
  if (!size || size % 2 !== 0) throw new Error("Фрагмент озвучки содержит неполную запись.");
  return { path: scratch, offset: 0, samples: size / 2 };
}

function speechRanges(source: AssemblySource, pcm: PcmFile): AudioRange[] {
  const ranges = [];
  let start = 0;
  const position = (time: number) =>
    time === source.duration ? pcm.samples : Math.min(pcm.samples, Math.round(time * sampleRate));
  for (const { at, duration, resumeAt = at } of source.pauses ?? []) {
    const end = position(at);
    const next = position(resumeAt);
    if (
      at < 0 ||
      resumeAt > source.duration ||
      !Number.isFinite(end) ||
      end < start ||
      !Number.isFinite(next) ||
      next < end ||
      !Number.isFinite(duration) ||
      duration <= 0
    )
      throw new Error("Указана неверная граница точной паузы.");
    ranges.push({ start, end, pause: Math.round(duration * sampleRate) });
    start = next;
  }
  ranges.push({ start, end: pcm.samples, pause: 0 });
  return ranges;
}

function hasEdgePause(source: AssemblySource | undefined, atEnd: boolean) {
  return source?.pauses?.some(({ at }) => at === (atEnd ? source.duration : 0));
}

async function* pcmBlocks(pcm: PcmFile, start: number, end: number, signal?: AbortSignal) {
  const file = await open(pcm.path, "r");
  const buffer = Buffer.allocUnsafe(blockSize);
  try {
    for (let cursor = start; cursor < end;) {
      signal?.throwIfAborted();
      const { bytesRead } = await file.read(
        buffer,
        0,
        Math.min(buffer.length, (end - cursor) * 2),
        pcm.offset + cursor * 2,
      );
      if (!bytesRead || bytesRead % 2 !== 0)
        throw new Error("Фрагмент озвучки содержит неполную запись.");
      yield buffer.subarray(0, bytesRead);
      cursor += bytesRead / 2;
    }
  } finally {
    await file.close();
  }
}

async function measureLevel(pcm: PcmFile, signal?: AbortSignal): Promise<PcmLevel | undefined> {
  const windowSamples = sampleRate / 100;
  const edgeSilenceRms = 32;
  const targetRms = 3277;
  const peakLimit = 29_200;
  let peak = 0;
  let squareSum = 0;
  let windowLength = 0;
  let sample = 0;
  let first = pcm.samples;
  let last = 0;
  let activeSquares = 0;
  let activeSamples = 0;
  for await (const chunk of pcmBlocks(pcm, 0, pcm.samples, signal)) {
    for (let byte = 0; byte < chunk.length; byte += 2) {
      const value = chunk.readInt16LE(byte);
      peak = Math.max(peak, Math.abs(value));
      squareSum += value * value;
      windowLength++;
      sample++;
      if (windowLength < windowSamples && sample !== pcm.samples) continue;
      if (squareSum >= edgeSilenceRms ** 2 * windowLength) {
        first = Math.min(first, sample - windowLength);
        last = sample;
        activeSquares += squareSum;
        activeSamples += windowLength;
      }
      squareSum = 0;
      windowLength = 0;
    }
  }
  if (!activeSamples) return;
  const rms = Math.sqrt(activeSquares / activeSamples);
  return { first, last, gain: Math.min(8, targetRms / rms, peakLimit / peak) };
}

async function writeSilence(file: FileHandle, samples: number, signal?: AbortSignal) {
  if (!samples) return;
  const zeroes = Buffer.alloc(Math.min(samples * 2, blockSize));
  for (let bytes = samples * 2; bytes > 0; bytes -= zeroes.length) {
    signal?.throwIfAborted();
    await file.writeFile(zeroes.subarray(0, Math.min(bytes, zeroes.length)));
  }
}

async function copyPcm(
  file: FileHandle,
  pcm: PcmFile,
  start: number,
  end: number,
  signal?: AbortSignal,
  level?: PcmLevel,
) {
  if (start === end) return;
  const fade = Math.min(sampleRate / 200, Math.floor((end - start) / 2));
  let cursor = start;
  for await (const chunk of pcmBlocks(pcm, start, end, signal)) {
    if (level && fade) {
      for (let byte = 0; byte < chunk.length; byte += 2) {
        const ramp = Math.min(1, (cursor - start) / fade, (end - 1 - cursor) / fade);
        const sample = Math.round(chunk.readInt16LE(byte) * level.gain * ramp);
        chunk.writeInt16LE(sample, byte);
        cursor++;
      }
    }
    await file.writeFile(chunk);
  }
}

async function overrun(path: string, target: number, samples: number, signal?: AbortSignal) {
  let cursor = 0;
  let end = 0;
  for await (const chunk of pcmBlocks({ path, offset: 0, samples }, target, samples, signal)) {
    const last = chunk.findLastIndex((value) => value !== 0);
    if (last !== -1) end = cursor + Math.floor(last / 2) + 1;
    cursor += chunk.length / 2;
  }
  return end;
}

async function stretch(
  input: string,
  output: string,
  speed: number,
  target: number,
  signal?: AbortSignal,
) {
  let tempo = speed;
  for (let attempt = 0; attempt < 4; attempt++) {
    // Give the filter room to finish the last syllable. Only verified trailing
    // zeros may be removed when matching the sample count.
    const tail = Math.max(1920, Math.ceil(tempo * 960));
    const stages = Math.max(1, Math.ceil(Math.log2(tempo)));
    const factor = tempo ** (1 / stages);
    const filters = [`apad=pad_len=${tail}`, ...Array(stages).fill(`atempo=${factor}`)];
    const result = ffmpeg(
      [
        "-f",
        "s16le",
        "-ar",
        String(sampleRate),
        "-ac",
        "1",
        "-i",
        input,
        "-af",
        filters.join(","),
        "-f",
        "s16le",
        output,
      ],
      signal,
    );
    if ((await result.exited) !== 0) throw new Error("FFmpeg не смог изменить скорость озвучки.");
    const samples = (await stat(output)).size / 2;
    const excess = samples > target ? await overrun(output, target, samples, signal) : 0;
    if (!excess) return Math.min(samples, target);
    // atempo does not promise a sample-exact length. Correct its timing while
    // keeping the source and using pitch-preserving tempo in every pass.
    tempo *= 1 + (excess + 120 * (attempt + 1)) / target;
  }
  throw new Error("Не удалось подогнать длительность озвучки без обрезки речи.");
}

async function writeWave(
  path: string,
  scratch: string,
  fragments: Fragment[],
  speed: number,
  target: number,
  signal?: AbortSignal,
) {
  const file = await open(path, "wx");
  const timing: AssemblyTiming[] = [];
  let written = 0;
  let speech = 0;
  let renderedSpeech = 0;
  try {
    await file.writeFile(waveHeader(0));
    for (const [sourceIndex, { pcm, ranges, level }] of fragments.entries()) {
      for (const range of ranges) {
        signal?.throwIfAborted();
        if (range.start < range.end) {
          speech += range.end - range.start;
          const next = Math.round(speech / speed);
          const expected = next - renderedSpeech;
          if (speed === 1) {
            await copyPcm(file, pcm, range.start, range.end, signal, level);
          } else {
            const inputPath = join(scratch, "tempo-in.pcm");
            const outputPath = join(scratch, "tempo-out.pcm");
            const input = await open(inputPath, "w");
            try {
              await copyPcm(input, pcm, range.start, range.end, signal, level);
            } finally {
              await input.close();
            }
            if (!expected) throw new Error("Требуемая длительность слишком мала для записи.");
            const samples = await stretch(inputPath, outputPath, speed, expected, signal);
            await copyPcm(file, { path: outputPath, offset: 0, samples }, 0, samples, signal);
            await writeSilence(file, expected - samples, signal);
          }
          timing.push({
            sourceIndex,
            start: range.start / sampleRate,
            end: range.end / sampleRate,
            outputStart: written / sampleRate,
            outputEnd: (written + expected) / sampleRate,
          });
          written += expected;
          renderedSpeech = next;
        }
        await writeSilence(file, range.pause, signal);
        written += range.pause;
      }
    }
    const padding = Math.max(0, target - written);
    await writeSilence(file, padding, signal);
    written += padding;
    const { bytesWritten } = await file.write(waveHeader(written * 2), 0, headerSize, 0);
    if (bytesWritten !== headerSize) throw new Error("Не удалось записать заголовок WAV.");
    await file.sync();
    return { duration: written / sampleRate, timing };
  } finally {
    await file.close();
  }
}

export async function assembleFragmentAudio({
  jobDirectory,
  sources,
  readyOnly,
  sourceOnly,
  requestedDuration,
  speed = 1,
  approvedSpeed,
  signal,
}: {
  jobDirectory: string;
  sources: AssemblySource[];
  readyOnly?: boolean;
  sourceOnly?: boolean;
  requestedDuration?: number;
  speed?: number;
  approvedSpeed?: number;
  signal?: AbortSignal;
}): Promise<AssemblyResult> {
  if (!sources.length) throw new NarrationFragmentError("local", "Нет готовых фрагментов озвучки.");
  if (!Number.isFinite(speed) || speed < 0.75 || speed > 1.5)
    throw new NarrationFragmentError("local", "Скорость речи должна быть в диапазоне 0,75–1,5×.");
  const source = sources.length === 1 ? sources[0] : undefined;
  if (sourceOnly && source && !source.pauses?.length && speed === 1) return { ...source, source };
  signal?.throwIfAborted();
  const path = join(jobDirectory, readyOnly ? "preview.wav" : "assembly.wav");
  let scratch: string | undefined;
  try {
    await mkdir(jobDirectory, { recursive: true });
    scratch = await mkdtemp(join(jobDirectory, scratchPrefix));
    const fragments: Fragment[] = [];
    let speech = 0;
    let silence = 0;
    for (const [index, audio] of sources.entries()) {
      signal?.throwIfAborted();
      const pcm = await preparePcm(audio, join(scratch, `${index}.pcm`), signal);
      const ranges = speechRanges(audio, pcm);
      const level = await measureLevel(pcm, signal);
      const margin = Math.round(sampleRate * 0.06);
      const exactStart = hasEdgePause(audio, false) || hasEdgePause(sources[index - 1], true);
      const exactEnd = hasEdgePause(audio, true) || hasEdgePause(sources[index + 1], false);
      const trimStart =
        level && (index > 0 || exactStart)
          ? Math.max(0, level.first - (exactStart ? 0 : margin))
          : 0;
      const trimEnd =
        level && (index < sources.length - 1 || exactEnd)
          ? Math.min(pcm.samples, level.last + (exactEnd ? 0 : margin))
          : pcm.samples;
      for (const range of ranges) {
        range.start = Math.min(range.end, Math.max(range.start, trimStart));
        range.end = Math.max(range.start, Math.min(range.end, trimEnd));
        speech += range.end - range.start;
        silence += range.pause;
      }
      fragments.push({ pcm, ranges, level });
    }
    let target = 0;
    let fit: DurationFit | undefined;
    if (requestedDuration !== undefined) {
      target = Math.round(requestedDuration * sampleRate);
      if (target <= silence) throw new Error("Точные паузы занимают всю заданную длительность.");
      const requiredSpeed = speech / (target - silence);
      if (requiredSpeed > speed) {
        if (requiredSpeed <= automaticSpeedLimit || requiredSpeed === approvedSpeed) {
          speed = requiredSpeed;
        } else {
          fit = { requiredSpeed, limit: automaticSpeedLimit, targetDuration: requestedDuration };
          target = 0;
        }
      }
    }
    waveHeader(Math.max(target, Math.round(speech / speed) + silence) * 2);
    const temporary = join(scratch, "assembly.wav");
    const result = await writeWave(temporary, scratch, fragments, speed, target, signal);
    signal?.throwIfAborted();
    await rename(temporary, path);
    return { path, ...result, fit };
  } catch (error) {
    signal?.throwIfAborted();
    throw new NarrationFragmentError(
      "local",
      `Не удалось собрать озвучку из сохранённых фрагментов. Проверьте место на диске и FFmpeg, затем продолжите сборку. ${error instanceof Error && !("code" in error) ? error.message : ""}`.trim(),
    );
  } finally {
    if (scratch) await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
  }
}
