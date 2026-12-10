import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { open, readFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";

const frames = 52 * 24;
const rgbBytes = 108 * 192 * 3;
const referenceBytes = 27 * 48 * 3;
const voiceRate = 4000;
const run = (binary: string, args: string[]) =>
  execFileSync(binary, ["-v", "error", ...args], {
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });

function checkStreams(file: string, probe: string) {
  const { streams, format } = JSON.parse(
    run(probe, ["-show_streams", "-show_format", "-of", "json", file]).toString(),
  );
  const [video, audio] = streams;
  assert.equal(streams.length, 2, file);
  assert.deepEqual(
    [
      video.codec_name,
      video.width,
      video.height,
      video.avg_frame_rate,
      video.r_frame_rate,
      Number(video.nb_frames),
    ],
    ["h264", 1080, 1920, "24/1", "24/1", frames],
    file,
  );
  assert.deepEqual(
    [audio.codec_name, audio.channels, audio.sample_rate],
    ["aac", 2, "48000"],
    file,
  );
  for (const stream of [format, video, audio])
    assert.ok(Math.abs(Number(stream.duration) - 52) < 0.05, file + " duration");
  const { frames: timestamps } = JSON.parse(
    run(probe, [
      "-select_streams",
      "v:0",
      "-show_frames",
      "-show_entries",
      "frame=best_effort_timestamp_time",
      "-of",
      "json",
      file,
    ]).toString(),
  );
  assert.equal(timestamps.length, frames, file);
  for (let i = 0; i < frames; i++)
    assert.ok(
      Math.abs(Number(timestamps[i].best_effort_timestamp_time) - i / 24) < 0.000002,
      file + " PTS at frame " + i,
    );
}

function decodeAudio(file: string, ffmpeg: string) {
  const pcm = run(ffmpeg, ["-xerror", "-i", file, "-vn", "-f", "s16le", "-"]);
  const stride = 2 * 2;
  assert.ok(pcm.length >= 52 * 48000 * stride, file + " truncated PCM");
  return pcm;
}

function voiceSamples(ffmpeg: string, file: string) {
  const pcm = run(ffmpeg, [
    "-xerror",
    "-i",
    file,
    "-vn",
    "-af",
    "highpass=f=300",
    "-ac",
    "1",
    "-ar",
    String(voiceRate),
    "-f",
    "s16le",
    "-",
  ]);
  return new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
}

function voiceMatch(mix: Int16Array, voice: Int16Array, start: number) {
  const earliest = Math.max(0, Math.round(start * voiceRate) - 200);
  const latest = Math.min(mix.length - voice.length, Math.round(start * voiceRate) + 200);
  const energy = voice.reduce((sum, sample) => sum + sample ** 2, 0);
  let best = 0;
  for (let offset = earliest; offset <= latest; offset++) {
    let dot = 0;
    let mixEnergy = 0;
    for (let i = 0; i < voice.length; i++) {
      const sample = mix[offset + i]!;
      dot += voice[i]! * sample;
      mixEnergy += sample ** 2;
    }
    if (mixEnergy > 0) best = Math.max(best, dot / Math.sqrt(energy * mixEnergy));
  }
  return best;
}

async function checkNarration(studio: string, cli: string, ffmpeg: string, project: string) {
  const html = await readFile(join(project, "index.html"), "utf8");
  const tags = [...html.matchAll(/<audio\b[^>]*\bid="(voice-[^"]+)"[^>]*>/g)];
  assert.equal(tags.length, 6, "Expected six Clay narration tracks");
  const mix = [studio, cli].map((file) => voiceSamples(ffmpeg, file));
  const narration = resolve(project, "assets/narration") + sep;
  for (const [tag, id] of tags) {
    const source = tag.match(/\bsrc="([^"]+)"/)?.[1];
    const start = Number(tag.match(/\bdata-start="([^"]+)"/)?.[1]);
    assert.ok(source && Number.isFinite(start), "Invalid narration clip " + id);
    const path = resolve(project, source);
    assert.ok(path.startsWith(narration), "Narration must be under assets/narration");
    const track = voiceSamples(ffmpeg, path);
    const matches = mix.map((samples) => voiceMatch(samples, track, start));
    assert.ok(
      matches.every((score) => score >= 0.6),
      `Narration ${id} does not match the source at ${start}s (${matches.map((score) => score.toFixed(3)).join(", ")})`,
    );
    process.stdout.write(
      `Narration ${id}: ${matches.map((score) => score.toFixed(3)).join(", ")}\n`,
    );
  }
}

export async function verifyClayExports(
  studio: string,
  cli: string,
  ffmpeg: string,
  probe: string,
  work: string,
  project: string,
) {
  for (const file of [studio, cli]) checkStreams(file, probe);
  assert.ok(
    decodeAudio(studio, ffmpeg).equals(decodeAudio(cli, ffmpeg)),
    "Decoded stereo audio differs",
  );
  await checkNarration(studio, cli, ffmpeg, project);
  const reference = Bun.zstdDecompressSync(
    await Bun.file(new URL("../tests/fixtures/clay-24fps-full.rgb.zst", import.meta.url)).bytes(),
  );
  assert.equal(reference.length, frames * referenceBytes);
  const paths = [join(work, "studio.rgb"), join(work, "cli.rgb")] as const;
  for (const [file, raw] of [
    [studio, paths[0]],
    [cli, paths[1]],
  ] as const) {
    run(ffmpeg, [
      "-xerror",
      "-threads",
      "2",
      "-i",
      file,
      "-map",
      "0:v:0",
      "-vf",
      "scale=108:192:flags=area",
      "-fps_mode",
      "passthrough",
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      raw,
      "-map",
      "0:v:0",
      "-vf",
      "scale=27:48:flags=area",
      "-fps_mode",
      "passthrough",
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      raw + ".reference",
    ]);
  }
  for (const path of paths) {
    const actual = await Bun.file(path + ".reference").bytes();
    assert.equal(actual.length, reference.length);
    let worst = 0;
    for (let frame = 0; frame < frames; frame++) {
      const start = frame * referenceBytes;
      let sum = 0;
      for (let offset = start; offset < start + referenceBytes; offset++)
        sum += Math.abs(actual[offset]! - reference[offset]!);
      const mean = sum / referenceBytes;
      assert.ok(
        mean < 2,
        `${path}: Clay reference frame ${frame} differs (RGB MAE ${mean.toFixed(3)})`,
      );
      worst = Math.max(worst, mean);
    }
    process.stdout.write(`${path}: reference max RGB MAE ${worst.toFixed(3)}\n`);
  }
  await using left = await open(paths[0], "r");
  await using right = await open(paths[1], "r");
  for (const handle of [left, right]) assert.equal((await handle.stat()).size, frames * rgbBytes);
  const a = Buffer.alloc(rgbBytes),
    b = Buffer.alloc(rgbBytes);
  let worst = 0,
    total = 0;
  for (let i = 0; i < frames; i++) {
    const reads = await Promise.all([left.read(a), right.read(b)]);
    for (const read of reads) assert.equal(read.bytesRead, rgbBytes);
    let delta = 0;
    for (let j = 0; j < rgbBytes; j++) delta += Math.abs(a[j]! - b[j]!);
    const mean = delta / rgbBytes;
    assert.ok(mean < 2, "Studio/CLI RGB mismatch at frame " + i + " (MAE " + mean + ")");
    worst = Math.max(worst, mean);
    total += mean;
  }
  process.stdout.write(
    `${frames} frame pairs, RGB MAE mean ${(total / frames).toFixed(3)}, max ${worst.toFixed(3)}. Stereo PCM identical; six narration clips match their source.\n`,
  );
}
