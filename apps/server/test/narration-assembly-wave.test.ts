import { beginTurnEdit } from "../src/features/agent-turns/edits/turn-edit";
import { digest } from "../src/infrastructure/digests";
import {
  retryNarrationTiming,
  stageNarrationAudio,
} from "../src/features/narration/recording/publication";
import {
  loadPendingNarration,
  savePendingNarration,
} from "../src/features/narration/persistence/pending";
import { storeSpeechWords } from "../src/features/narration/timing/word-cache";
import {
  publishComposition,
  compositionSnapshot,
  renderSnapshot,
} from "../src/features/compositions/composition-revisions";
import { attachNarration } from "../src/features/narration/recording/import";
import { briefFiles } from "../src/features/video-brief/brief.service";
import { projectTemplateComposition } from "../src/features/projects/project-templates";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assembleFragmentAudio } from "../src/features/narration/audio/assembly";
import { narrationLevels, wrapNarrationPcm } from "../src/features/narration/audio/wave";
const sampleRate = 24_000;

test.skipIf(!process.env.BESTGEN_FFMPEG_DIR)(
  "first lesson WAV import uses the narration script without paid recognition",
  async () => {
    const folder = await mkdtemp(join(tmpdir(), "bestgen-lesson-import-"));
    try {
      await Bun.write(
        join(folder, "index.html"),
        projectTemplateComposition("lesson-player", "16:9"),
      );
      await Bun.write(join(folder, briefFiles.narration), "Привет [pause:0.2] мир");
      const { bytes } = wrapNarrationPcm(new Uint8Array(sampleRate * 2 * 6));
      await attachNarration(folder, bytes, "wav", 6);
      const html = await Bun.file(join(folder, "index.html")).text();
      expect(
        html.includes('data-bestgen-words="[[0,3,&quot;Привет&quot;],[3,6,&quot;мир&quot;]]"'),
      ).toBe(true);
      expect(html.includes("data-bestgen-levels=")).toBe(true);
      const source = html.replace(
        "</main>",
        '<div hidden data-start="1" data-lesson-action="pause"></div><div hidden data-start="2" data-lesson-action="resume"></div></main>',
      );
      await Bun.write(join(folder, "index.html"), source);
      for (const revisionNumber of [1, 2]) {
        await Bun.write(join(folder, "notes.txt"), String(revisionNumber));
        const { revision } = await publishComposition(folder, folder);
        const authored = await Bun.file(
          join(compositionSnapshot(folder, revision)!, "index.html"),
        ).text();
        const rendered = await Bun.file(
          join(renderSnapshot(folder, revision)!, "index.html"),
        ).text();
        expect(authored === source).toBe(true);
        expect(rendered.match(/<audio /g)).toHaveLength(2);
        expect(rendered.includes('data-playback-start="1"')).toBe(true);
      }
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  },
  // Includes FFmpeg import and two full lesson bundles on Windows.
  15_000,
);
test.skipIf(!process.env.BESTGEN_FFMPEG_DIR)(
  "mascot envelope follows speech energy and silence at 60 fps",
  async () => {
    const samples = new Int16Array(sampleRate);
    samples.fill(1000, 4000, 8000);
    samples.fill(6000, 8000, 12000);
    const { bytes } = wrapNarrationPcm(new Uint8Array(samples.buffer));
    const dir = await mkdtemp(join(tmpdir(), "bestgen-levels-"));
    const path = join(dir, "test.wav");
    let levels: Buffer;
    try {
      await Bun.write(path, bytes);
      levels = Buffer.from(await narrationLevels(path), "base64");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    expect(levels).toHaveLength(60);
    expect(levels[9]).toBe(0);
    expect(levels[10]).toBeGreaterThan(0);
    expect(levels[20]).toBeGreaterThan(levels[10]!);
    expect(levels[30]).toBe(0);
  },
);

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

test.skipIf(!process.env.BESTGEN_FFMPEG_DIR)(
  "failed lesson audio decode preserves measured phrase times and allows retry",
  async () => {
    const folder = await mkdtemp(join(tmpdir(), "bestgen-lesson-retry-"));
    try {
      const path = join(folder, "index.html");
      const extra = wrapNarrationPcm(new Uint8Array(sampleRate * 2)).bytes;
      const line = "assets/narration/" + digest(extra) + ".wav";
      const source = projectTemplateComposition("lesson-player", "16:9").replace(
        "</main>",
        '<audio src="' +
          line +
          '" data-track-index="4" data-start="1" data-duration="1"></audio><div hidden data-bestgen-cue="Привет" data-lesson-action="chat"></div></main>',
      );
      await Bun.write(path, source);
      await Bun.write(
        join(folder, "voice.wav"),
        wrapNarrationPcm(new Uint8Array(sampleRate * 12)).bytes,
      );
      const file = await stageNarrationAudio(folder, join(folder, "voice.wav"), "wav");
      await storeSpeechWords(join(folder, file), [{ word: "Привет", start: 0.5, end: 1 }]);
      await Bun.write(join(folder, line), "bad audio");
      await savePendingNarration(folder, {
        sourceDigest: digest(source),
        textVersion: digest(""),
        file,
        duration: 6,
        message: "test",
      });
      const retry = () => retryNarrationTiming(folder, new AbortController().signal);
      await expect(retry()).rejects.toThrow("громкость");
      expect((await loadPendingNarration(folder, source))?.cueStarts).toEqual([["Привет", 0.5]]);
      expect((await Bun.file(path).text()) === source).toBe(true);
      await Bun.write(join(folder, line), extra);
      await retry();
      const updated = await Bun.file(path).text();
      expect(updated.includes('data-lesson-action="chat" data-start="0.5"')).toBe(true);
      expect(await loadPendingNarration(folder, updated)).toBeNull();
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  },
);

test("agent publication preserves explicitly muted new and existing tracks", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-voice-"));
  const workspace = await mkdtemp(join(tmpdir(), "bestgen-voice-agent-"));
  try {
    const path = join(folder, "index.html");
    const muted = '<audio id="music" src="music.wav" data-hidden></audio>';
    const source = projectTemplateComposition("title", "16:9").replace(
      "</main>",
      muted + "</main>",
    );
    await Bun.write(path, source);
    const edit = await beginTurnEdit(folder, workspace, true);
    await edit.prepareWorkspace();
    const bytes = wrapNarrationPcm(new Uint8Array(sampleRate * 2)).bytes;
    const line = "assets/narration/" + digest(bytes) + ".wav";
    await Bun.write(join(workspace, line), bytes);
    await edit.narrationDraft.onStagedClip(line, "Привет!", 1);
    const voice = `<audio id="voice" src="${line}" data-start="0" data-duration="1" data-hidden></audio>`;
    await Bun.write(join(workspace, "index.html"), source.replace("</main>", voice + "</main>"));
    await edit.publish({
      projectId: crypto.randomUUID(),
      turn: { engine: "codex", id: crypto.randomUUID() },
      scene: undefined,
      signal: new AbortController().signal,
    });
    const published = await Bun.file(path).text();
    expect(published).toContain(muted);
    expect(published).toContain(voice);
  } finally {
    for (const root of [folder, workspace]) await rm(root, { recursive: true, force: true });
  }
});

test.skipIf(!process.env.BESTGEN_FFMPEG_DIR)(
  "agent publication embeds the staged line captions and envelope in the editable lesson",
  async () => {
    const folder = await mkdtemp(join(tmpdir(), "bestgen-lesson-line-"));
    const workspace = await mkdtemp(join(tmpdir(), "bestgen-lesson-agent-"));
    try {
      const path = join(folder, "index.html");
      const source = projectTemplateComposition("lesson-player", "16:9");
      await Bun.write(path, source);
      const edit = await beginTurnEdit(folder, workspace, true);
      await edit.prepareWorkspace();
      const bytes = wrapNarrationPcm(new Uint8Array(sampleRate * 2)).bytes;
      const line = "assets/narration/" + digest(bytes) + ".wav";
      await Bun.write(join(workspace, line), bytes);
      await edit.narrationDraft.onStagedClip(line, "Всё верно!", 1);
      await Bun.write(
        join(workspace, "index.html"),
        source.replace(
          "</main>",
          '<audio src="' +
            line +
            '" data-track-index="4" data-start="1" data-duration="1"></audio></main>',
        ),
      );
      await edit.publish({
        projectId: crypto.randomUUID(),
        turn: { engine: "codex", id: crypto.randomUUID() },
        scene: undefined,
        signal: new AbortController().signal,
      });
      const html = await Bun.file(path).text();
      expect(
        html.includes('data-bestgen-words="[[0,0.5,&quot;Всё&quot;],[0.5,1,&quot;верно!&quot;]]"'),
      ).toBe(true);
      expect(html.includes('data-bestgen-levels="' + line + "|")).toBe(true);
      expect(html.includes('data-lesson-part="')).toBe(false);
    } finally {
      for (const root of [folder, workspace]) await rm(root, { recursive: true, force: true });
    }
  },
);
