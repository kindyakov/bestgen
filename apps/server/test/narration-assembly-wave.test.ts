import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assembleFragmentAudio } from "../src/features/narration/narration-fragment-wave";
import { wrapNarrationPcm } from "../src/features/narration/narration-wave";

const sampleRate = 24_000;

async function fixture(
  directory: string,
  name: string,
  duration: number,
  amplitude = 8_000,
  edgeSilence = 0,
) {
  const samples = new Int16Array(duration * sampleRate);
  for (
    let index = edgeSilence * sampleRate;
    index < samples.length - edgeSilence * sampleRate;
    index++
  ) {
    const frequency = index / sampleRate > duration - 0.25 ? 440 : 220;
    samples[index] = Math.round(
      amplitude * Math.sin((2 * Math.PI * frequency * index) / sampleRate),
    );
  }
  const wave = wrapNarrationPcm(new Uint8Array(samples.buffer));
  const path = join(directory, name + ".wav");
  await Bun.write(path, wave.bytes);
  return { path, size: wave.bytes.length, duration, extension: "wav" as const };
}

async function readSamples(path: string) {
  const wave = await Bun.file(path).arrayBuffer();
  return new Int16Array(wave, 44);
}

test("inserts 1.5 seconds of silence at a verified point without changing the saved take", async () => {
  const jobDirectory = await mkdtemp(join(tmpdir(), "bestgen-narration-assembly-"));
  try {
    const source = await fixture(jobDirectory, "take", 2);
    const result = await assembleFragmentAudio({
      jobDirectory,
      sources: [{ ...source, pauses: [{ at: 1, duration: 1.5 }] }],
      sourceOnly: true,
    });
    const samples = await readSamples(result.path);
    expect(result.source).toBeUndefined();
    expect(result.duration).toBe(3.5);
    expect(samples.length).toBe(84_000);
    expect(samples.subarray(24_000, 60_000).every((sample) => sample === 0)).toBe(true);
    expect(samples.subarray(60_000).some((sample) => sample !== 0)).toBe(true);
    expect(samples[23_999]).toBe(0);
    expect(samples[60_000]).toBe(0);
    expect((await readSamples(source.path)).length).toBe(48_000);
  } finally {
    await rm(jobDirectory, { recursive: true, force: true });
  }
});

test("asks for the exact speed above 1.15× and keeps the whole take pending approval", async () => {
  const jobDirectory = await mkdtemp(join(tmpdir(), "bestgen-narration-assembly-"));
  try {
    const source = await fixture(jobDirectory, "take", 95);
    const result = await assembleFragmentAudio({
      jobDirectory,
      sources: [source],
      requestedDuration: 60,
    });
    expect(result.fit).toEqual({ requiredSpeed: 95 / 60, limit: 1.15, targetDuration: 60 });
    expect(result.duration).toBe(95);
    expect((await readSamples(result.path)).length).toBe(2_280_000);
  } finally {
    await rm(jobDirectory, { recursive: true, force: true });
  }
});

test.skipIf(!process.env.BESTGEN_FFMPEG_DIR)(
  "fits 95 seconds into 60 with approval and retains the distinct sound at the end",
  async () => {
    const jobDirectory = await mkdtemp(join(tmpdir(), "bestgen-narration-assembly-"));
    try {
      const source = await fixture(jobDirectory, "take", 95);
      const result = await assembleFragmentAudio({
        jobDirectory,
        sources: [source],
        requestedDuration: 60,
        approvedSpeed: 95 / 60,
      });
      expect(result.fit).toBeUndefined();
      expect(result.duration).toBe(60);
      const samples = await readSamples(result.path);
      expect(samples.length).toBe(1_440_000);
      const ending = samples.subarray(-2_400);
      const crossings = ending.filter(
        (sample, index) => sample > 0 && (ending[index - 1] ?? 0) <= 0,
      );
      expect(crossings.length).toBeGreaterThan(35);
      expect(crossings.length).toBeLessThan(49);
      await expect(
        assembleFragmentAudio({ jobDirectory, sources: [source], speed: 95 / 60 }),
      ).rejects.toThrow("0,75–1,5");
    } finally {
      await rm(jobDirectory, { recursive: true, force: true });
    }
  },
);

test.skipIf(!process.env.BESTGEN_FFMPEG_DIR)(
  "automatically fits at 1.15× and leaves exact pauses at their original length",
  async () => {
    const jobDirectory = await mkdtemp(join(tmpdir(), "bestgen-narration-assembly-"));
    try {
      const source = await fixture(jobDirectory, "take", 23);
      const sources = [{ ...source, pauses: [{ at: 0, duration: 1.5 }] }];
      const result = await assembleFragmentAudio({
        jobDirectory,
        sources,
        requestedDuration: 21.5,
      });
      expect(result.fit).toBeUndefined();
      expect(result.duration).toBe(21.5);
      expect(
        (await readSamples(result.path)).subarray(0, 36_000).every((sample) => sample === 0),
      ).toBe(true);
      const shorter = await assembleFragmentAudio({
        jobDirectory,
        sources,
        requestedDuration: 21.499,
      });
      expect(shorter.fit?.requiredSpeed).toBeGreaterThan(1.15);
      expect(shorter.duration).toBe(24.5);
    } finally {
      await rm(jobDirectory, { recursive: true, force: true });
    }
  },
);

test("matches the two takes in level and removes excess silence at their join", async () => {
  const jobDirectory = await mkdtemp(join(tmpdir(), "bestgen-narration-assembly-"));
  try {
    const loud = await fixture(jobDirectory, "loud", 1, 28_000, 0.2);
    const quiet = await fixture(jobDirectory, "quiet", 1, 2_000, 0.2);
    const output = await assembleFragmentAudio({ jobDirectory, sources: [loud, quiet] });
    const samples = await readSamples(output.path);
    // Measure well inside either take, independently of its fade or gap.
    const peak = (start: number, end: number) =>
      samples.subarray(start, end).reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    expect(peak(28_000, 30_000) / peak(9_000, 11_000)).toBeCloseTo(1, 1);
    expect(peak(0, samples.length)).toBeLessThan(30_000);
    expect(output.duration).toBeGreaterThan(1.6);
    expect(output.duration).toBeLessThan(1.8);
  } finally {
    await rm(jobDirectory, { recursive: true, force: true });
  }
});

test("replaces excess recorded silence at a fragment join with the exact pause", async () => {
  const jobDirectory = await mkdtemp(join(tmpdir(), "bestgen-narration-assembly-"));
  try {
    const first = await fixture(jobDirectory, "first", 1, 8_000, 0.2);
    const second = await fixture(jobDirectory, "second", 1, 8_000, 0.2);
    const result = await assembleFragmentAudio({
      jobDirectory,
      sources: [{ ...first, pauses: [{ at: 1, duration: 1.5 }] }, second],
    });
    expect(result.duration).toBe(3.1);
    const samples = await readSamples(result.path);
    expect(samples.subarray(19_200, 55_200).every((sample) => sample === 0)).toBe(true);
    expect(samples.subarray(19_000, 19_200).some((sample) => sample !== 0)).toBe(true);
    expect(samples.subarray(55_200, 55_400).some((sample) => sample !== 0)).toBe(true);
  } finally {
    await rm(jobDirectory, { recursive: true, force: true });
  }
});
