import { expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../src/api";
import { wrapNarrationPcm } from "../src/features/narration/narration-wave";
import userFiles from "../src/infrastructure/user-files.json";

const ffmpegDirectory = process.env.BESTGEN_FFMPEG_DIR;
const renderBrowser = process.env.HYPERFRAMES_BROWSER_PATH;

test.skipIf(!ffmpegDirectory || !renderBrowser)(
  "exports Gemini narration aligned to a Russian cue without sending audio to intermediaries",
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
    const samples = new Int16Array(24_000);
    for (let i = 0; i < samples.length; i++)
      samples[i] = Math.round(
        6000 * Math.sin((2 * Math.PI * 440 * i) / 24_000),
      );
    const wav = wrapNarrationPcm(new Uint8Array(samples.buffer)).bytes;
    const models: string[] = [];
    const transport = spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(
        async (
          input: Parameters<typeof fetch>[0],
          init?: Parameters<typeof fetch>[1],
        ) => {
          const request = new Request(input, init);
          expect(request.url).toBe(
            "https://generativelanguage.googleapis.com/v1beta/interactions",
          );
          expect(request.headers.get("x-goog-api-key")).toBe(key);
          const payload = (await request.json()) as { model: string };
          models.push(payload.model);
          const content =
            payload.model === "gemini-transcribe-1"
              ? {
                  type: "text",
                  text: "Привет мир",
                  annotations: [
                    {
                      type: "word_info",
                      text: "Привет",
                      start_offset: "0.100s",
                      end_offset: "0.400s",
                    },
                    {
                      type: "word_info",
                      text: "мир",
                      start_offset: "0.500s",
                      end_offset: "0.800s",
                    },
                  ],
                }
              : {
                  type: "audio",
                  mime_type: "audio/wav",
                  data: Buffer.from(wav).toString("base64"),
                };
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
        `<!doctype html><html><head><meta charset="utf-8"></head><body><main id="root" data-composition-id="main" data-start="0" data-duration="1" data-width="320" data-height="180" style="background:#246"><section class="clip" data-start="0" data-duration="0.2" data-track-index="0">Привет</section><section class="clip" data-start="0.2" data-duration="0.8" data-track-index="0" data-bestgen-cue="мир">Мир</section></main></body></html>`,
        { createPath: true },
      );
      await Bun.write(join(folder, "narration.md"), "Привет мир");
      const post = (path: string, body?: object) =>
        api.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
      const opened = await post("/projects/open", { folder });
      expect(opened.status).toBe(200);
      const project = await opened.json();
      const result = await post(
        `/projects/${project.projectId}/narration/synthesize`,
      );
      expect(result.status).toBe(200);
      const narrated = await result.json();
      expect(models).toEqual(["gemini-3.8-flash-tts", "gemini-transcribe-1"]);
      const composition = await Bun.file(join(folder, "index.html")).text();
      expect(composition).toContain('data-bestgen-cue="мир"');
      expect(composition).toMatch(
        /data-start="0\.5"[^>]*data-bestgen-cue="мир"/,
      );
      const started = await post("/exports", {
        projectId: project.projectId,
        revision: narrated.revision,
      });
      expect(started.status).toBe(202);
      const { id } = await started.json();
      const deadline = Date.now() + 60_000;
      let bytes: Uint8Array | undefined;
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
      expect(bytes).toBeDefined();
      expect(Buffer.from(bytes!).includes(key)).toBe(false);
      const path = join(directory, "export.mp4");
      await Bun.write(path, bytes!);
      const probe = Bun.spawnSync([
        join(
          ffmpegDirectory!,
          process.platform === "win32" ? "ffprobe.exe" : "ffprobe",
        ),
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type",
        "-of",
        "csv=p=0",
        path,
      ]);
      expect(probe.exitCode).toBe(0);
      expect(probe.stdout.toString()).toContain("video");
      expect(probe.stdout.toString()).toContain("audio");
      const decoded = Bun.spawnSync([
        join(
          ffmpegDirectory!,
          process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg",
        ),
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
      expect(decoded.stdout.length).toBeGreaterThan(20_000);
      expect(decoded.stdout.some((byte) => byte !== 0)).toBe(true);
      expect(models).toEqual(["gemini-3.8-flash-tts", "gemini-transcribe-1"]);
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
