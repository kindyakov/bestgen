import { childEnvironment } from "@bestgen/child-env";
import { join } from "node:path";
const sampleRate = 24_000;
const bytesPerSample = 2;

function pcmProcess(input: Blob, options: string[]) {
  const binary = process.env.BESTGEN_FFMPEG_DIR
    ? join(process.env.BESTGEN_FFMPEG_DIR, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg")
    : "ffmpeg";
  return Bun.spawn(
    [
      binary,
      "-v",
      "error",
      ...options,
      "-ac",
      "1",
      "-ar",
      String(sampleRate),
      "-f",
      "s16le",
      "pipe:1",
    ],
    {
      env: childEnvironment(),
      stdin: input,
      stdout: "pipe",
      stderr: "ignore",
      timeout: 90_000,
    },
  );
}

async function decodePcm(input: Uint8Array<ArrayBuffer>, options: string[]) {
  const child = pcmProcess(new Blob([input]), options);
  const [code, output] = await Promise.all([
    child.exited,
    new Response(child.stdout).arrayBuffer(),
  ]);
  if (code !== 0 || !output.byteLength)
    throw new Error("FFmpeg не смог подготовить дорожку озвучки.");
  return new Uint8Array(output);
}

// One byte per animation frame. Keep the envelope with the recording so seeks and
// offline renders need neither a playing audio element nor a browser audio context.
export async function narrationLevels(path: string) {
  const child = pcmProcess(Bun.file(path), ["-i", "pipe:0"]);
  const levels: number[] = [];
  let energy = 0;
  let count = 0;
  let lowByte: number | undefined;
  function flush() {
    const rms = Math.sqrt(energy / count) / 32768;
    levels.push(rms < 0.005 ? 0 : Math.round(255 * Math.min(1, Math.sqrt(rms * 4))));
    count = 0;
    energy = 0;
  }
  // Pipe chunks may end in the middle of a little-endian sample or an animation frame.
  for await (const chunk of child.stdout) {
    for (let i = 0; i < chunk.length; i++) {
      const byte = chunk[i]!;
      if (lowByte === undefined) {
        lowByte = byte;
        continue;
      }
      const sample = ((byte << 24) >> 16) | lowByte;
      lowByte = undefined;
      energy += sample * sample;
      if (++count === sampleRate / 60) flush();
    }
  }
  if (count) flush();
  if ((await child.exited) !== 0 || !levels.length || lowByte !== undefined)
    throw new Error("Не удалось вычислить громкость для Бестича.");
  return Buffer.from(levels).toString("base64");
}

function wave(pcm: Uint8Array, samples: number) {
  const dataLength = samples * bytesPerSample;
  const output = new Uint8Array(44 + dataLength);
  const header = new DataView(output.buffer);
  const ascii = new TextEncoder();
  output.set(ascii.encode("RIFF"), 0);
  header.setUint32(4, output.length - 8, true);
  output.set(ascii.encode("WAVEfmt "), 8);
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * bytesPerSample, true);
  header.setUint16(32, bytesPerSample, true);
  header.setUint16(34, 16, true);
  output.set(ascii.encode("data"), 36);
  header.setUint32(40, dataLength, true);
  output.set(pcm.subarray(0, dataLength), 44);
  return output;
}

export function wrapNarrationPcm(pcm: Uint8Array) {
  if (!pcm.length || pcm.length % bytesPerSample !== 0)
    throw new Error("Провайдер вернул неполную запись PCM.");
  const samples = pcm.length / bytesPerSample;
  return { bytes: wave(pcm, samples), duration: samples / sampleRate };
}

export async function prepareNarrationWave(
  audio: Uint8Array<ArrayBuffer>,
  requestedDuration?: number,
) {
  let pcm = await decodePcm(audio, ["-i", "pipe:0"]);
  const sourceSamples = pcm.byteLength / bytesPerSample;
  const samples =
    requestedDuration === undefined
      ? sourceSamples
      : Math.max(1, Math.round(requestedDuration * sampleRate));
  if (sourceSamples > samples) {
    // Chaining atempo filters keeps samples from being skipped for speeds above 2×.
    const steps = Math.ceil(Math.log2(sourceSamples / samples));
    const speed = (sourceSamples / samples) ** (1 / steps);
    const filters = Array.from({ length: steps }, () => `atempo=${speed}`).join(",");
    pcm = await decodePcm(pcm, [
      "-f",
      "s16le",
      "-ar",
      String(sampleRate),
      "-ac",
      "1",
      "-i",
      "pipe:0",
      "-af",
      filters,
    ]);
  }
  const spoken = pcm.subarray(0, samples * bytesPerSample);
  return {
    bytes: wave(spoken, spoken.byteLength / bytesPerSample),
    duration: samples / sampleRate,
  };
}
