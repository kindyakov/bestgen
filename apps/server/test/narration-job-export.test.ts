import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import userFiles from "../src/infrastructure/user-files.json";

const ffmpeg = process.env.BESTGEN_FFMPEG_DIR;
const browser = process.env.HYPERFRAMES_BROWSER_PATH;
const hourMp4 = process.env.BESTGEN_TEST_HOUR_MP4 === "1";
const hourMp4Timeout = 20 * 60_000;
if (hourMp4 && (!ffmpeg || !browser)) {
  throw new Error(
    "Set BESTGEN_FFMPEG_DIR and HYPERFRAMES_BROWSER_PATH for the hour-long MP4 test.",
  );
}

const runInFreshStudio = `
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { api } from ${JSON.stringify(new URL("../src/api.ts", import.meta.url).href)};
import { wrapNarrationPcm } from ${JSON.stringify(
  new URL("../src/features/narration/audio/wave.ts", import.meta.url).href,
)};

const [stage, folder, report] = Bun.argv.slice(1);
const samples = new Int16Array(stage === "hour-interrupt" ? 60 * 24_000 : 24_000);
for (let i = 0; i < samples.length; i++) {
  samples[i] = Math.round(6000 * Math.sin((2 * Math.PI * 440 * i) / 24_000));
}
const wav = wrapNarrationPcm(new Uint8Array(samples.buffer)).bytes;
const audioBase64 = Buffer.from(wav).toString("base64");
const firstResponse = Promise.withResolvers();
const calls = [];
const previousFetch = fetch;
globalThis.fetch = Object.assign(async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (["127.0.0.1", "localhost"].includes(url.hostname)) return previousFetch(request);
  if (url.href !== "https://generativelanguage.googleapis.com/v1beta/interactions")
    throw new Error("Unexpected request: " + request.url);
  if (request.headers.get("x-goog-api-key") !== "fixture-narration-job-export")
    throw new Error("Expected the fixture key.");
  const serialized = JSON.stringify(await request.json());
  const part = serialized.includes("Вторая реплика") ? "second" : "first";
  calls.push(part);
  if (stage === "first" && part === "second") {
    await firstResponse.promise;
    return Response.json({ error: { status: "INVALID_ARGUMENT" } }, { status: 422 });
  }
  firstResponse.resolve();
  return Response.json({
    status: "completed",
    steps: [{
      type: "model_output",
      content: [{ type: "audio", mime_type: "audio/wav", data: audioBase64 }],
    }],
  });
}, { preconnect: previousFetch.preconnect });

async function json(path, input) {
  const response = await api.request(path, input === undefined ? undefined : {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(response.status + " " + JSON.stringify(payload));
  return payload;
}

async function waitFor(read, done, timeout = 50_000, interval = 125) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await read();
    if (done(value)) return value;
    await Bun.sleep(interval);
  }
  throw new Error("Timed out waiting for Studio.");
}

async function exportMp4(published, filename, timeout) {
  const { id } = await json("/exports", { projectId: published.projectId, revision: published.revision });
  await waitFor(async () => json("/exports/" + id), (state) => {
    if (state.status === "failed") throw new Error(state.message);
    return state.status === "ready";
  }, timeout);
  const download = await api.request("/exports/" + id + "/download");
  if (!download.ok) throw new Error("MP4 download failed: " + download.status);
  await Bun.write(join(folder, filename), download);
}

const project = await json("/projects/open", { folder });
const narration = "/projects/" + project.projectId + "/narration";
const path = narration + "/jobs";
if (stage === "hour-interrupt") {
  const { id } = await json(path, {});
  const storage = join(folder, ".bestgen-narration", "jobs", id);
  const bytes = await waitFor(async () => {
    const scratch = (await readdir(storage)).find((name) => name.startsWith("assembly-"));
    if (!scratch) return 0;
    return (await stat(join(storage, scratch, "assembly.wav"), { throwIfNoEntry: false }))?.size ?? 0;
  }, (size) => size > 1_000_000 && size < 172_800_044, 50_000, 5);
  await Bun.write(report, JSON.stringify({ calls, id, partialBytes: bytes }));
  process.exit(77);
} else if (stage === "hour-reopen") {
  const [before] = (await json(path)).jobs;
  const previous = await json(narration + "/settings");
  await json(path + "/" + before.id + "/resume", {});
  const job = await waitFor(async () => (await json(path)).jobs.find(job => job.id === before.id),
    (job) => {
      if (job?.status === "failed") throw new Error(job.message);
      return job?.status === "completed";
    });
  const settings = await json(narration + "/settings");
  const download = await api.request(path + "/" + job.id + "/audio");
  if (!download.ok) throw new Error("WAV download failed: " + download.status);
  const bytes = await Bun.write(join(folder, "lecture.wav"), download);
  const exportTimeout = Number(process.env.BESTGEN_TEST_HOUR_TIMEOUT);
  if (exportTimeout) {
    const published = await json("/projects/open", { folder });
    await exportMp4(published, "lecture.mp4", exportTimeout);
  }
  await Bun.write(report, JSON.stringify({ calls, before, previous: previous.recording, job, bytes, recording: settings.recording }));
} else if (stage === "first") {
  const planned = await json(path + "/plan", {});
  const { id } = await json(path, { fingerprint: planned.fingerprint });
  const job = await waitFor(async () => (await json(path)).jobs.find(job => job.id === id),
    (job) => job?.status === "failed");
  await Bun.write(report, JSON.stringify({ calls, planned, job }));
} else {
  const [before] = (await json(path)).jobs;
  await json(path + "/" + before.id + "/resume", {});
  const job = await waitFor(async () => (await json(path)).jobs.find(job => job.id === before.id),
    (job) => job?.status === "completed");
  const published = await json("/projects/open", { folder });
  await exportMp4(published, "output.mp4");
  await Bun.write(report, JSON.stringify({ calls, before, job }));
}
`;

async function freshStudio(
  stage: "first" | "resume" | "hour-interrupt" | "hour-reopen",
  directory: string,
  folder: string,
  state: string,
) {
  const report = join(directory, stage + ".json");
  const processResult = Bun.spawn(
    [process.execPath, "--no-env-file", "-e", runInFreshStudio, stage, folder, report],
    {
      env: {
        ...process.env,
        BESTGEN_STATE_DIR: state,
        BESTGEN_TEST_HOUR_TIMEOUT: hourMp4 ? String(hourMp4Timeout) : "",
        GEMINI_API_KEY: "fixture-narration-job-export",
      },
      stdout: "pipe",
      stderr: "pipe",
      timeout: stage === "hour-reopen" && hourMp4 ? hourMp4Timeout + 15_000 : 65_000,
    },
  );
  const [exit, stdout, stderr] = await Promise.all([
    processResult.exited,
    new Response(processResult.stdout).text(),
    new Response(processResult.stderr).text(),
  ]);
  const expectedExit = stage === "hour-interrupt" ? 77 : 0;
  if (exit !== expectedExit)
    throw new Error(`Studio ${stage} exited with ${exit}\n${stdout}\n${stderr}`);
  return Bun.file(report).json();
}

test.skipIf(!ffmpeg || !browser)(
  "a restarted Studio resumes only the missing fragment and exports the retained recording",
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "bestgen-narration-job-export-"));
    const folder = join(directory, "project");
    const state = join(directory, "state");
    try {
      await Bun.write(
        join(state, userFiles.settings),
        JSON.stringify({
          provider: "gemini",
          providers: { gemini: { model: "gemini-3.8-flash-tts", voice: "Kore" } },
        }),
      );
      await Bun.write(
        join(folder, "index.html"),
        '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="root" data-composition-id="main" data-start="0" data-duration="2" data-width="320" data-height="180" style="background:#246"><section class="clip" data-start="0" data-duration="2" data-track-index="0">Текст диктора</section></main></body></html>',
      );
      await Bun.write(
        join(folder, "narration.md"),
        [
          "Первая реплика служит образцом для синтеза и сохранения фрагмента записи. "
            .repeat(9)
            .trim(),
          "Вторая реплика проверяет повторную отправку недостающего фрагмента записи. "
            .repeat(9)
            .trim(),
        ].join("\n\n"),
      );
      const first = await freshStudio("first", directory, folder, state);
      expect(first.planned).toMatchObject({ totalFragments: 2, newFragments: 2 });
      expect(first.job).toMatchObject({ readyFragments: 1, totalFragments: 2, status: "failed" });
      expect(first.calls.toSorted()).toEqual(["first", "second"]);

      const resumed = await freshStudio("resume", directory, folder, state);
      expect(resumed.before).toMatchObject({ id: first.job.id, readyFragments: 1 });
      expect(resumed.job).toMatchObject({ id: first.job.id, readyFragments: 2, duration: 2 });
      expect(resumed.calls).toEqual(["second"]);

      const probe = Bun.spawnSync([
        join(ffmpeg!, process.platform === "win32" ? "ffprobe.exe" : "ffprobe"),
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type",
        "-of",
        "csv=p=0",
        join(folder, "output.mp4"),
      ]);
      expect(probe.exitCode).toBe(0);
      expect(probe.stdout.toString().trim().split(/\r?\n/).toSorted()).toEqual(["audio", "video"]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
  { timeout: 120_000 },
);

test.skipIf(!ffmpeg)(
  "an interrupted hour of narration resumes without synthesizing takes again and streams as WAV",
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "bestgen-narration-hour-"));
    const folder = join(directory, "project");
    const state = join(directory, "state");
    try {
      await Bun.write(
        join(state, userFiles.settings),
        JSON.stringify({
          provider: "gemini",
          providers: { gemini: { model: "gemini-3.8-flash-tts", voice: "Kore" } },
        }),
      );
      await Bun.write(
        join(folder, "index.html"),
        '<!doctype html><html><body><main id="root" data-composition-id="main" data-start="0" data-duration="1" data-width="160" data-height="90" data-fps="1" data-no-timeline style="background:#246"></main></body></html>',
      );
      await Bun.write(
        join(folder, "narration.md"),
        Array.from(
          { length: 60 },
          (_, index) =>
            `Часть ${index + 1} лекции. Контролируемый источник озвучки для проверки сохранения и экспорта.`,
        ).join("\n\n"),
      );
      const interrupted = await freshStudio("hour-interrupt", directory, folder, state);
      expect(interrupted.calls).toHaveLength(60);
      expect(interrupted.partialBytes).toBeGreaterThan(1_000_000);
      expect(interrupted.partialBytes).toBeLessThan(172_800_044);

      const reopened = await freshStudio("hour-reopen", directory, folder, state);
      expect(reopened.calls).toEqual([]);
      expect(reopened.before).toMatchObject({ id: interrupted.id, readyFragments: 60 });
      expect(reopened.before.status).not.toBe("completed");
      expect(reopened.previous).toBeFalsy();
      expect(reopened.job).toMatchObject({
        id: interrupted.id,
        status: "completed",
        duration: 3600,
      });
      expect(reopened.recording).toMatchObject({ duration: 3600 });
      expect(reopened.bytes).toBe(172_800_044);
      const probe = Bun.spawnSync([
        join(ffmpeg!, process.platform === "win32" ? "ffprobe.exe" : "ffprobe"),
        "-v",
        "error",
        "-show_entries",
        "stream=codec_name,sample_rate,channels:format=duration",
        "-of",
        "json",
        join(folder, "lecture.wav"),
      ]);
      expect(probe.exitCode).toBe(0);
      expect(JSON.parse(probe.stdout.toString())).toMatchObject({
        streams: [{ codec_name: "pcm_s16le", sample_rate: "24000", channels: 1 }],
        format: { duration: "3600.000000" },
      });
      if (hourMp4) {
        const exported = Bun.spawnSync([
          join(ffmpeg!, process.platform === "win32" ? "ffprobe.exe" : "ffprobe"),
          "-v",
          "error",
          "-show_entries",
          "stream=codec_type,duration,avg_frame_rate",
          "-of",
          "json",
          join(folder, "lecture.mp4"),
        ]);
        expect(exported.exitCode).toBe(0);
        const streams = JSON.parse(exported.stdout.toString()).streams;
        expect(streams).toEqual([
          expect.objectContaining({
            codec_type: "video",
            duration: "3600.000000",
            avg_frame_rate: "1/1",
          }),
          expect.objectContaining({ codec_type: "audio", duration: "3600.000000" }),
        ]);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
  { timeout: hourMp4 ? hourMp4Timeout + 150_000 : 135_000 },
);
