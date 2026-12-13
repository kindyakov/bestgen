import { expect, spyOn, test } from "bun:test";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../src/api";
import { wrapNarrationPcm } from "../src/features/narration/audio/wave";
import userFiles from "../src/infrastructure/user-files.json";

const ffmpegDirectory = process.env.BESTGEN_FFMPEG_DIR;
const renderBrowser = process.env.HYPERFRAMES_BROWSER_PATH;

function tone(frequency: number) {
  const pcm = new Int16Array(12_000);
  for (let index = 0; index < pcm.length; index++)
    pcm[index] = Math.round(6000 * Math.sin((2 * Math.PI * frequency * index) / 24_000));
  return wrapNarrationPcm(new Uint8Array(pcm.buffer)).bytes;
}

function post(path: string, body: object) {
  return api.request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function downloadExport(projectId: string, revision: string) {
  const started = await post("/exports", { projectId, revision });
  expect(started.status).toBe(202);
  const { id } = await started.json();
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    const status = await (await api.request(`/exports/${id}`)).json();
    if (status.status === "ready") {
      const file = await api.request(`/exports/${id}/download`);
      expect(file.status).toBe(200);
      expect(file.headers.get("content-type")).toBe("video/mp4");
      return new Uint8Array(await file.arrayBuffer());
    }
    if (status.status === "failed") throw new Error(status.message);
    await Bun.sleep(125);
  }
  throw new Error("Экспорт остался незавершённым.");
}

async function expectAudioVideo(directory: string, name: string, bytes: Uint8Array) {
  const ffprobe = join(ffmpegDirectory!, process.platform === "win32" ? "ffprobe.exe" : "ffprobe");
  const exportedPath = join(directory, name + ".mp4");
  await Bun.write(exportedPath, bytes);
  const probe = Bun.spawnSync([
    ffprobe,
    "-v",
    "error",
    "-show_entries",
    "stream=codec_type",
    "-of",
    "csv=p=0",
    exportedPath,
  ]);
  expect(probe.exitCode).toBe(0);
  expect(probe.stdout.toString().trim().split(/\r?\n/).toSorted()).toEqual(["audio", "video"]);
}

for (const [provider, endpoint] of [
  ["routerai", "https://routerai.ru/api/v1/audio/speech"],
  ["polza", "https://polza.ai/api/v1/audio/speech"],
] as const) {
  test.skipIf(!ffmpegDirectory || !renderBrowser)(
    `a legacy ${provider} project opens offline and exports both its old and renewed narration`,
    async () => {
      const directory = await mkdtemp(join(tmpdir(), "bestgen-narration-legacy-"));
      const previousDirectory = process.env.BESTGEN_STATE_DIR;
      const state = join(directory, "state");
      const projectFolder = join(directory, "project");
      const accessKey = `fixture-legacy-key-${provider}`;
      const knownAudio = "assets/narration/legacy.wav";
      const model = "fixture/legacy-model";
      const voice = "legacy-voice";
      const source = `<!doctype html><html><head><meta charset="utf-8"></head><body>
      <main id="root" data-composition-id="main" data-start="0" data-duration="0.5" data-width="320" data-height="180" style="background:#246">
      <audio id="bestgen-narration" src="${knownAudio}" data-start="0" data-duration="0.5" data-track-index="0"></audio>
      </main></body></html>`;
      process.env.BESTGEN_STATE_DIR = state;
      const get = spyOn(Bun.secrets, "get").mockResolvedValue(null);
      const set = spyOn(Bun.secrets, "set").mockRejectedValue(
        new Error("Fixture keyring unavailable"),
      );
      const drop = spyOn(Bun.secrets, "delete").mockResolvedValue(false);
      const transport = spyOn(globalThis, "fetch").mockImplementation(
        Object.assign(
          async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
            const request = new Request(input, init);
            expect(request.url).toBe(endpoint);
            expect(request.headers.get("authorization")).toBe(`Bearer ${accessKey}`);
            expect(await request.json()).toMatchObject({ model, voice, input: "Новая реплика." });
            return new Response(tone(660), { headers: { "content-type": "audio/wav" } });
          },
          { preconnect: fetch.preconnect },
        ),
      );
      const oldWave = tone(440);
      try {
        await Bun.write(
          join(state, userFiles.settings),
          JSON.stringify({
            provider,
            providers: { [provider]: { apiKey: accessKey, model, voice } },
          }),
          { createPath: true },
        );
        await Bun.write(join(projectFolder, knownAudio), oldWave, { createPath: true });
        await Bun.write(join(projectFolder, "index.html"), source);
        await Bun.write(join(projectFolder, "narration.md"), "Новая реплика.");
        const opened = await post("/projects/open", { folder: projectFolder });
        expect(opened.status).toBe(200);
        const first = await opened.json();
        expect(first.files).toContain(knownAudio);
        expect(first.files).not.toContain(`${knownAudio}.timing.json`);
        expect(transport).not.toHaveBeenCalled();
        const oldExport = await downloadExport(first.projectId, first.revision);
        expect(transport).not.toHaveBeenCalled();

        const result = await api.request(`/projects/${first.projectId}/narration/synthesize`, {
          method: "POST",
        });
        expect(result.status).toBe(200);
        const renewed = await result.json();
        expect(transport).toHaveBeenCalledTimes(1);
        expect(renewed.revision).not.toBe(first.revision);
        expect(renewed.files).toContain(knownAudio);
        expect(await Bun.file(join(projectFolder, knownAudio)).bytes()).toEqual(oldWave);
        const activeComposition = await Bun.file(join(projectFolder, "index.html")).text();
        const activeWav = activeComposition.match(/<audio[^>]+src="([^"]+\.wav)"/)?.[1];
        expect(activeWav).toBeDefined();
        expect(activeWav).not.toBe(knownAudio);
        expect(renewed.files).toContain(activeWav);
        expect(await Bun.file(join(projectFolder, activeWav!)).bytes()).not.toEqual(oldWave);
        const renewedExport = await downloadExport(renewed.projectId, renewed.revision);
        expect(transport).toHaveBeenCalledTimes(1);

        for (const [name, bytes] of [
          ["old", oldExport],
          ["renewed", renewedExport],
        ] as const) {
          expect(Buffer.from(bytes).includes(accessKey)).toBe(false);
          await expectAudioVideo(directory, name, bytes);
        }
        expect(await Bun.file(join(projectFolder, "index.html")).text()).not.toContain(accessKey);
      } finally {
        transport.mockRestore();
        get.mockRestore();
        set.mockRestore();
        drop.mockRestore();
        if (previousDirectory === undefined) delete process.env.BESTGEN_STATE_DIR;
        else process.env.BESTGEN_STATE_DIR = previousDirectory;
        await rm(directory, { recursive: true, force: true });
      }
    },
    { timeout: 120_000 },
  );
}

test.skipIf(!ffmpegDirectory || !renderBrowser)(
  "a manually imported WAV survives transfer to a fresh Studio and exports without a provider",
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "bestgen-narration-import-"));
    const previousDirectory = process.env.BESTGEN_STATE_DIR;
    const projectFolder = join(directory, "project");
    const transferred = join(directory, "transferred");
    const wave = tone(440);
    const transport = spyOn(globalThis, "fetch").mockRejectedValue(
      new Error("Narration import and export should work offline"),
    );
    process.env.BESTGEN_STATE_DIR = join(directory, "state");
    try {
      await Bun.write(
        join(projectFolder, "index.html"),
        '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="root" data-composition-id="main" data-start="0" data-duration="0.5" data-width="320" data-height="180" style="background:#246"></main></body></html>',
      );
      const opened = await post("/projects/open", { folder: projectFolder });
      expect(opened.status).toBe(200);
      const { projectId } = await opened.json();
      const form = new FormData();
      form.set("file", new File([wave], "recording.wav", { type: "audio/wav" }));
      const imported = await api.request("/projects/" + projectId + "/narration/import", {
        method: "POST",
        body: form,
      });
      expect(imported.status).toBe(200);
      const { files } = (await imported.json()) as { files: string[] };
      const recording = files.find(
        (file) => file.startsWith("assets/narration/") && file.endsWith(".wav"),
      );
      expect(recording).toBeDefined();

      await cp(projectFolder, transferred, { recursive: true });
      process.env.BESTGEN_STATE_DIR = join(directory, "fresh-state");
      const reopened = await post("/projects/open", { folder: transferred });
      expect(reopened.status).toBe(200);
      const copy = await reopened.json();
      const settings = await api.request("/projects/" + copy.projectId + "/narration/settings");
      expect(settings.status).toBe(200);
      const { recording: metadata } = await settings.json();
      expect(metadata).toEqual({ duration: 0.5, settingsChanged: false });
      expect(await Bun.file(join(transferred, recording!)).bytes()).toEqual(wave);
      await expectAudioVideo(
        directory,
        "imported",
        await downloadExport(copy.projectId, copy.revision),
      );
      expect(transport).not.toHaveBeenCalled();
    } finally {
      transport.mockRestore();
      if (previousDirectory === undefined) delete process.env.BESTGEN_STATE_DIR;
      else process.env.BESTGEN_STATE_DIR = previousDirectory;
      await rm(directory, { recursive: true, force: true });
    }
  },
  { timeout: 120_000 },
);
