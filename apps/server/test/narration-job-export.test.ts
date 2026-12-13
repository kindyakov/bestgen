import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import userFiles from "../src/infrastructure/user-files.json";

const ffmpeg = process.env.BESTGEN_FFMPEG_DIR;
const browser = process.env.HYPERFRAMES_BROWSER_PATH;

const runInFreshStudio = `
import { join } from "node:path";
import { api } from ${JSON.stringify(new URL("../src/api.ts", import.meta.url).href)};
import { wrapNarrationPcm } from ${JSON.stringify(
  new URL("../src/features/narration/narration-wave.ts", import.meta.url).href,
)};

const [stage, folder, report] = Bun.argv.slice(1);
const samples = new Int16Array(24_000);
for (let i = 0; i < samples.length; i++) {
  samples[i] = Math.round(6000 * Math.sin((2 * Math.PI * 440 * i) / 24_000));
}
const wav = wrapNarrationPcm(new Uint8Array(samples.buffer)).bytes;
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
      content: [{ type: "audio", mime_type: "audio/wav", data: Buffer.from(wav).toString("base64") }],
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

async function waitFor(read, done) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const value = await read();
    if (done(value)) return value;
    await Bun.sleep(125);
  }
  throw new Error("Timed out waiting for Studio.");
}

const project = await json("/projects/open", { folder });
const path = "/projects/" + project.projectId + "/narration/jobs";
if (stage === "first") {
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
  const { id } = await json("/exports", { projectId: project.projectId, revision: published.revision });
  await waitFor(async () => json("/exports/" + id), (state) => {
    if (state.status === "failed") throw new Error(state.message);
    return state.status === "ready";
  });
  const download = await api.request("/exports/" + id + "/download");
  if (!download.ok) throw new Error("MP4 download failed: " + download.status);
  await Bun.write(join(folder, "output.mp4"), download);
  await Bun.write(report, JSON.stringify({ calls, before, job }));
}
`;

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
      async function studio(stage: "first" | "resume") {
        const report = join(directory, stage + ".json");
        const processResult = Bun.spawn(
          [process.execPath, "-e", runInFreshStudio, stage, folder, report],
          {
            env: {
              ...process.env,
              BESTGEN_STATE_DIR: state,
              GEMINI_API_KEY: "fixture-narration-job-export",
            },
            stdout: "pipe",
            stderr: "pipe",
            timeout: 65_000,
          },
        );
        const [exit, stdout, stderr] = await Promise.all([
          processResult.exited,
          new Response(processResult.stdout).text(),
          new Response(processResult.stderr).text(),
        ]);
        if (exit) throw new Error(`Studio ${stage} exited with ${exit}\n${stdout}\n${stderr}`);
        return Bun.file(report).json();
      }

      const first = await studio("first");
      expect(first.planned).toMatchObject({ totalFragments: 2, newFragments: 2 });
      expect(first.job).toMatchObject({ readyFragments: 1, totalFragments: 2, status: "failed" });
      expect(first.calls.toSorted()).toEqual(["first", "second"]);

      const resumed = await studio("resume");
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
