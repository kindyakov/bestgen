import { expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { narrationTrack, parseEditableTimeline } from "@bestgen/hyperframes/editing";
import { api } from "../src/api";
import { wrapNarrationPcm } from "../src/features/narration/audio/wave";
import userFiles from "../src/infrastructure/user-files.json";

const ffmpegDirectory = process.env.BESTGEN_FFMPEG_DIR;
const renderBrowser = process.env.HYPERFRAMES_BROWSER_PATH;

function tone(frequency: number, duration: number) {
  const samples = new Int16Array(24_000 * duration);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.round(6000 * Math.cos((2 * Math.PI * frequency * i) / 24_000));
  }
  const wav = wrapNarrationPcm(new Uint8Array(samples.buffer)).bytes;
  return Buffer.from(wav).toString("base64");
}

test.skipIf(!ffmpegDirectory || !renderBrowser)(
  "exports the retimed montage after replacing a saved middle take",
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "bestgen-gemini-export-"));
    const previousState = process.env.BESTGEN_STATE_DIR;
    const previousKey = process.env.GEMINI_API_KEY;
    const key = "fixture-gemini-export-key";
    const folder = join(directory, "project");
    process.env.BESTGEN_STATE_DIR = join(directory, "state");
    process.env.GEMINI_API_KEY = key;
    const get = spyOn(Bun.secrets, "get").mockResolvedValue(null);
    const set = spyOn(Bun.secrets, "set").mockRejectedValue(
      new Error("Fixture keyring unavailable"),
    );
    const drop = spyOn(Bun.secrets, "delete").mockResolvedValue(false);
    const takes = [
      { word: "Начало", data: tone(440, 1), start: "0.100s" },
      { word: "Середина", data: tone(550, 1), start: "0.100s" },
      { word: "Конец", data: tone(660, 1), start: "0.100s" },
      { word: "Середина", data: tone(770, 2), start: "0.200s" },
    ];
    const synthesized: string[] = [];
    const recognized: string[] = [];
    const transport = spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(
        async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
          const request = new Request(input, init);
          expect(request.url).toBe("https://generativelanguage.googleapis.com/v1beta/interactions");
          expect(request.headers.get("x-goog-api-key")).toBe(key);
          const payload = (await request.json()) as {
            model: string;
            input: [{ data?: string; content?: [{ text: string }] }];
          };
          const part = payload.input[0];
          let content;
          if (payload.model === "gemini-transcribe-1") {
            const take = takes.find(({ data }) => data === part.data);
            if (!take) throw new Error("Expected recognition of an original take");
            recognized.push(take.word);
            content = {
              type: "text",
              text: take.word,
              annotations: [
                {
                  type: "word_info",
                  text: take.word,
                  start_offset: take.start,
                  end_offset: "0.800s",
                },
              ],
            };
          } else {
            expect(payload.model).toBe("gemini-3.8-flash-tts");
            const text = part.content?.[0].text;
            const matching = takes.filter(({ word }) => text === `${word}.`);
            const take = synthesized.includes(matching[0]?.word ?? "") ? matching[1] : matching[0];
            if (!take) throw new Error(`Unexpected synthesis request: ${text}`);
            synthesized.push(take.word);
            content = { type: "audio", mime_type: "audio/wav", data: take.data };
          }
          return Response.json({
            status: "completed",
            steps: [{ type: "model_output", content: [content] }],
          });
        },
        { preconnect: fetch.preconnect },
      ),
    );
    try {
      await Bun.write(
        join(process.env.BESTGEN_STATE_DIR, userFiles.settings),
        JSON.stringify({
          provider: "gemini",
          providers: {
            gemini: { model: "gemini-3.8-flash-tts", voice: "Kore" },
          },
        }),
        { createPath: true },
      );
      await Bun.write(
        join(folder, "index.html"),
        `<!doctype html><html><head><meta charset="utf-8"><style>.clip { position:absolute; inset:0 }</style></head>
        <body><main id="root" data-composition-id="main" data-start="0" data-duration="3.5" data-width="320" data-height="180">
          <section class="clip" data-bestgen-scene="Начало" data-start="0" data-duration="1" data-track-index="0" style="background:red"></section>
          <section class="clip" data-bestgen-scene="Середина" data-start="1" data-duration="1" data-track-index="0" data-bestgen-cue="Середина" style="background:lime"></section>
          <section class="clip" data-bestgen-scene="Конец" data-start="2" data-duration="1.5" data-track-index="0" data-bestgen-cue="Конец" style="background:blue"></section>
        </main></body></html>`,
        { createPath: true },
      );
      await Bun.write(
        join(folder, "narration.md"),
        "Начало. [pause:0.25] Середина. [pause:0.25] Конец.",
      );
      const post = (path: string, body?: object) =>
        api.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
      const opened = await post("/projects/open", { folder });
      expect(opened.status).toBe(200);
      const project = await opened.json();
      const narration = `/projects/${project.projectId}/narration`;
      const fragments = `${narration}/fragments`;
      const result = await post(`${narration}/synthesize`);
      if (!result.ok) {
        throw new Error(
          `Initial narration failed after synthesizing ${synthesized.join(", ")}: ${await result.text()}`,
        );
      }
      const before = await Bun.file(join(folder, "index.html")).text();
      expect(narrationTrack(before)?.duration).toBeCloseTo(3.5, 2);
      const { fragments: initialFragments } = await (await api.request(fragments)).json();
      expect(initialFragments).toHaveLength(3);
      const middle = initialFragments[1];
      async function waitForJob(response: Response) {
        expect(response.status).toBe(200);
        const { id } = await response.json();
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          const { jobs } = await (await api.request(`${narration}/jobs`)).json();
          const job = jobs.find((entry: { id: string }) => entry.id === id);
          if (job?.status === "completed") return;
          if (job?.status === "failed") throw new Error(job.message);
          await Bun.sleep(20);
        }
        throw new Error("Narration job did not complete");
      }
      await waitForJob(await post(`${fragments}/${middle.id}/takes`, { mode: "new" }));
      const { fragments: withAlternate } = await (await api.request(fragments)).json();
      const alternate = withAlternate[1].takes.find(
        ({ id }: { id: string }) => id !== middle.activeTake,
      );
      const selected = await api.request(`${fragments}/${middle.id}/selection`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ take: alternate.id }),
      });
      expect(selected.status).toBe(200);
      expect(await Bun.file(join(folder, "index.html")).text()).toBe(before);
      await waitForJob(await post(`${fragments}/assemble`, { allowTimingRecognition: true }));
      const reopened = await post("/projects/open", { folder });
      expect(reopened.status).toBe(200);
      const narrated = await reopened.json();
      const composition = await Bun.file(join(folder, "index.html")).text();
      expect(narrationTrack(composition)?.duration).toBeCloseTo(4.5, 2);
      expect(narrationTrack(composition)?.timing).toBeDefined();
      expect(narrationTrack(composition)?.timing).not.toBe(narrationTrack(before)?.timing);
      const scenes = parseEditableTimeline(composition).elements.filter(
        ({ type }) => type === "scene",
      );
      expect(scenes[1]?.startTime).toBeCloseTo(1.45, 2);
      expect(scenes[2]?.startTime).toBeCloseTo(3.6, 2);
      expect((scenes[1]?.startTime ?? 0) + (scenes[1]?.duration ?? 0)).toBeCloseTo(3.6, 2);
      const request = { projectId: project.projectId, revision: narrated.revision };
      const started = await post("/exports", request);
      expect(started.status).toBe(202);
      const { id } = await started.json();
      const deadline = Date.now() + 60_000;
      let bytes: Uint8Array<ArrayBuffer> | undefined;
      while (Date.now() < deadline) {
        const status = await (await api.request(`/exports/${id}`)).json();
        if (status.status === "failed") throw new Error(status.message);
        if (status.status === "ready") {
          const file = await api.request(`/exports/${id}/download`);
          expect(file.status).toBe(200);
          expect(file.headers.get("content-type")).toBe("video/mp4");
          bytes = new Uint8Array(await file.arrayBuffer());
          break;
        }
        await Bun.sleep(125);
      }
      if (!bytes) throw new Error("Экспорт остался незавершённым.");
      expect(Buffer.from(bytes).includes(key)).toBe(false);

      const repeated = await post("/exports", request);
      expect(repeated.status).toBe(202);
      expect(await repeated.json()).toMatchObject({ id, status: "ready" });
      const redownload = await api.request(`/exports/${id}/download`);
      expect(redownload.status).toBe(200);
      expect(new Uint8Array(await redownload.arrayBuffer())).toEqual(bytes);

      const path = join(directory, "export.mp4");
      await Bun.write(path, bytes);
      const probe = Bun.spawnSync([
        join(ffmpegDirectory!, process.platform === "win32" ? "ffprobe.exe" : "ffprobe"),
        "-v",
        "error",
        "-show_entries",
        "format=duration:stream=codec_type",
        "-of",
        "csv=p=0",
        path,
      ]);
      expect(probe.exitCode).toBe(0);
      expect(probe.stdout.toString()).toContain("video");
      expect(probe.stdout.toString()).toContain("audio");
      const exportedDuration = Number(probe.stdout.toString().trim().split(/\r?\n/).at(-1));
      expect(exportedDuration).toBeCloseTo(4.5, 1);
      const decoded = Bun.spawnSync([
        join(ffmpegDirectory!, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"),
        "-v",
        "error",
        "-i",
        path,
        "-map",
        "0:a:0",
        "-f",
        "s16le",
        "-ac",
        "1",
        "-ar",
        "24000",
        "pipe:1",
      ]);
      expect(decoded.exitCode).toBe(0);
      expect(decoded.stdout.length).toBeGreaterThan(190_000);
      expect(decoded.stdout.some((byte) => byte !== 0)).toBe(true);
      const readFrame = (time: number) => {
        const frame = Bun.spawnSync([
          join(ffmpegDirectory!, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"),
          "-v",
          "error",
          "-ss",
          String(time),
          "-i",
          path,
          "-frames:v",
          "1",
          "-vf",
          "scale=1:1",
          "-f",
          "rawvideo",
          "-pix_fmt",
          "rgb24",
          "pipe:1",
        ]);
        expect(frame.exitCode).toBe(0);
        return frame.stdout;
      };
      expect(readFrame(3.1)[1]).toBeGreaterThan(230);
      expect(readFrame(4.1)[2]).toBeGreaterThan(230);
      expect(synthesized.toSorted()).toEqual(["Конец", "Начало", "Середина", "Середина"]);
      expect(recognized.toSorted()).toEqual(["Конец", "Начало", "Середина", "Середина"]);
    } finally {
      transport.mockRestore();
      get.mockRestore();
      set.mockRestore();
      drop.mockRestore();
      if (previousState === undefined) delete process.env.BESTGEN_STATE_DIR;
      else process.env.BESTGEN_STATE_DIR = previousState;
      if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previousKey;
      await rm(directory, { recursive: true, force: true });
    }
  },
  { timeout: 120_000 },
);
