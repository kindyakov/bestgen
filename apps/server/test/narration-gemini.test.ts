import { expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { childEnvironment } from "@bestgen/child-env";
import { startAgentVoice } from "../src/features/agent-turns/narration/bridge";
import { checkNarrationSettings } from "../src/features/narration/providers/check";
import { createVoiceClips } from "../src/features/narration/takes/voices";
import { wrapNarrationPcm } from "../src/features/narration/audio/wave";
const api = "https://generativelanguage.googleapis.com/v1beta";
const draft = {
  provider: "gemini",
  model: "gemini-3.8-flash-tts",
  voice: "Kore",
  apiKey: "fixture-google-key",
  instructions: "Спокойно и разборчиво",
} as const;
const signal = new AbortController().signal;

function transport(handle: (request: Request) => Response | Promise<Response>): typeof fetch {
  return Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const request = new Request(input, init);
      expect(request.headers.get("x-goog-api-key")).toBe(draft.apiKey);
      expect(request.url).not.toContain(draft.apiKey);
      return handle(request);
    },
    { preconnect: fetch.preconnect },
  );
}

test("Google Gemini connection check authenticates without synthesizing audio", async () => {
  const result = await checkNarrationSettings(
    draft,
    signal,
    transport((request) => {
      expect(request.method).toBe("GET");
      expect(request.url).toBe(`${api}/models/${draft.model}`);
      return Response.json({ name: `models/${draft.model}` });
    }),
  );
  expect(result).toEqual({ model: draft.model, voice: draft.voice, verification: "connection" });
});

test("Google Gemini speaks Cyrillic with separate style and returns the final audio block as WAV", async () => {
  const pcm = Buffer.alloc(12_000, 1);
  const sample = await checkNarrationSettings(
    { ...draft, includeAudio: true },
    signal,
    transport(async (request) => {
      expect(request.url).toBe(`${api}/interactions`);
      expect(request.method).toBe("POST");
      expect(await request.json()).toMatchObject({
        model: draft.model,
        store: false,
        input: [
          {
            type: "user_input",
            content: [
              {
                type: "text",
                text: "Проверка озвучки.",
                annotations: [{ type: "speech_metadata", style: draft.instructions }],
              },
            ],
          },
        ],
        response_format: { type: "audio" },
        generation_config: { speech_config: [{ voice: "Kore" }] },
      });
      return Response.json({
        status: "completed",
        steps: [
          {
            type: "model_output",
            content: [
              {
                type: "audio",
                mime_type: "audio/l16;rate=24000",
                data: Buffer.alloc(24_000, 2).toString("base64"),
              },
            ],
          },
          {
            type: "model_output",
            content: [
              { type: "audio", mime_type: "audio/l16;rate=24000", data: pcm.toString("base64") },
              { type: "text", text: "Готово." },
            ],
          },
        ],
      });
    }),
  );
  expect(sample).toMatchObject({ audioMime: "audio/wav", verification: "synthesis" });
  const bytes = Buffer.from(sample.audioBase64!, "base64");
  expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
  expect(bytes.toString("ascii", 8, 12)).toBe("WAVE");
  expect(bytes.readUInt32LE(24)).toBe(24_000);
  expect(bytes.byteLength).toBe(44 + pcm.byteLength);
  expect(bytes.subarray(44)).toEqual(pcm);
});

test.each([
  [401, "отклонил API-ключ"],
  [404, "модель Google Gemini недоступна"],
] as const)(
  "Google Gemini explains HTTP %d without exposing Google error details",
  async (status, message) => {
    const task = checkNarrationSettings(
      draft,
      signal,
      transport(() => Response.json({ error: { message: draft.apiKey } }, { status })),
    );
    await expect(task).rejects.toThrow(message);
    await expect(task).rejects.not.toThrow(draft.apiKey);
  },
);

test("Google Gemini rejects a completed synthesis with no audio", async () => {
  await expect(
    checkNarrationSettings(
      { ...draft, includeAudio: true },
      signal,
      transport(() => Response.json({ status: "completed", steps: [] })),
    ),
  ).rejects.toThrow("пустую запись");
});

test("the agent synthesizes a Gemini clip with its own instruction using the existing voice operation", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-gemini-agent-"));
  const previous = process.env.BESTGEN_STATE_DIR;
  const previousKey = process.env.GEMINI_API_KEY;
  const previousProvider = process.env.BESTGEN_TTS_PROVIDER;
  process.env.BESTGEN_STATE_DIR = join(folder, "state");
  process.env.GEMINI_API_KEY = draft.apiKey;
  process.env.BESTGEN_TTS_PROVIDER = "gemini";
  const text = "Знакомство с проектом.";
  const instructions = "Радостно";
  const bridge = await startAgentVoice(folder, randomUUID(), (workspace, lines, signal) =>
    createVoiceClips(
      workspace,
      lines,
      signal,
      transport(async (request) => {
        expect(request.url).toBe(`${api}/interactions`);
        expect(await request.json()).toMatchObject({
          model: "gemini-3.8-flash-lite-tts",
          input: [
            {
              content: [{ text, annotations: [{ type: "speech_metadata", style: instructions }] }],
            },
          ],
          generation_config: { speech_config: [{ voice: "Puck" }] },
        });
        return Response.json({
          status: "completed",
          steps: [
            {
              type: "model_output",
              content: [
                {
                  type: "audio",
                  mime_type: "audio/l16",
                  data: Buffer.alloc(24_000, 1).toString("base64"),
                },
              ],
            },
          ],
        });
      }),
    ),
  );
  try {
    await Bun.write(
      join(folder, ".bestgen-lines.json"),
      JSON.stringify({
        lines: [
          { id: "intro", text, instructions, voice: "Puck", model: "gemini-3.8-flash-lite-tts" },
        ],
      }),
    );
    const child = Bun.spawn([process.execPath, bridge.helper, ".bestgen-lines.json"], {
      cwd: folder,
      stdout: "pipe",
      env: childEnvironment(),
      timeout: 5000,
    });
    const [exit, output] = await Promise.all([child.exited, new Response(child.stdout).text()]);
    expect(exit).toBe(0);
    expect(output).not.toContain(draft.apiKey);
    expect(JSON.parse(output)).toMatchObject({
      lines: [
        {
          id: "intro",
          model: "gemini-3.8-flash-lite-tts",
          voice: "Puck",
          duration: 0.5,
        },
      ],
    });
  } finally {
    await bridge.close();
    if (previous === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = previous;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    if (previousProvider === undefined) delete process.env.BESTGEN_TTS_PROVIDER;
    else process.env.BESTGEN_TTS_PROVIDER = previousProvider;
    await rm(folder, { recursive: true, force: true });
  }
});

test("Google Gemini retries only timing from the saved WAV in a fresh server process", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-gemini-timing-"));
  const project = join(folder, "project");
  const oldAudio = "assets/narration/older.wav";
  const source = `<!doctype html><html><head><meta charset="utf-8"></head><body>
  <main id="root" data-composition-id="main" data-start="0" data-width="320" data-height="180" data-duration="1">
    <div id="intro" class="clip" data-bestgen-cue="Привет мир" data-start="0" data-duration="1" data-track-index="1"></div>
    <audio id="bestgen-narration" src="${oldAudio}" data-start="0" data-duration="1" data-track-index="2"></audio>
  </main></body></html>`;
  const { bytes } = wrapNarrationPcm(new Uint8Array(48_000));
  async function server(operation: "synthesize" | "retry-timing") {
    const code = `
      import { api } from "./apps/server/src/api.ts";
      import { createHash } from "node:crypto";
      const operation = ${JSON.stringify(operation)};
      const project = ${JSON.stringify(project)};
      const requests = [];
      globalThis.fetch = async (input, init) => {
        const request = new Request(input, init);
        if (
          request.url !== ${JSON.stringify(api + "/interactions")} ||
          request.headers.get("x-goog-api-key") !== process.env.GEMINI_API_KEY
        ) throw new Error("Unexpected Google request");
        const body = await request.json();
        if (body.model === "gemini-3.8-flash-tts") {
          requests.push({ model: body.model, text: body.input[0].content[0].text });
          return Response.json({
            status: "completed",
            steps: [{ type: "model_output", content: [{
              type: "audio", mime_type: "audio/wav",
              data: Buffer.from(await Bun.file(${JSON.stringify(join(folder, "fixture.wav"))}).arrayBuffer()).toString("base64"),
            }] }],
          });
        }
        requests.push({
          model: body.model, mode: body.generation_config.transcription_config.mode,
          digest: createHash("sha256").update(Buffer.from(body.input[0].data, "base64")).digest("hex"),
        });
        if (operation === "synthesize")
          return Response.json({ error: { message: process.env.GEMINI_API_KEY } }, { status: 503 });
        return Response.json({
          status: "completed",
          steps: [{ type: "model_output", content: [{
            type: "text", text: "Привет мир.",
            annotations: [
              { type: "word_info", text: "Привет", start_offset: "0.100s", end_offset: "0.300s" },
              { type: "word_info", text: "мир.", start_offset: "0.400s", end_offset: "0.900s" },
            ],
          }] }],
        });
      };
      const opened = await api.request("/projects/open", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ folder: project }),
      });
      if (!opened.ok) throw new Error(await opened.text());
      const base = "/projects/" + (await opened.json()).projectId + "/narration";
      const before = await (await api.request(base + "/pending")).json();
      const result = await api.request(base + "/" + operation, { method: "POST" });
      const after = await (await api.request(base + "/pending")).json();
      console.log("RESULT " + JSON.stringify({
        pid: process.pid, requests, before, after, status: result.status,
        failure: result.ok ? undefined : await result.text(),
      }));
    `;
    const child = Bun.spawn([process.execPath, "--no-env-file", "-e", code], {
      cwd: join(import.meta.dir, "../../.."),
      env: {
        ...childEnvironment(),
        BESTGEN_STATE_DIR: join(folder, "state"),
        BESTGEN_TTS_PROVIDER: "gemini",
        BESTGEN_TTS_MODEL: draft.model,
        BESTGEN_TTS_VOICE: "Kore",
        GEMINI_API_KEY: draft.apiKey,
      },
      stdout: "pipe",
      stderr: "pipe",
      timeout: 10_000,
    });
    const [exit, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    if (exit !== 0) throw new Error(stderr || stdout);
    expect(stdout).not.toContain(draft.apiKey);
    const report = stdout.split(/\r?\n/).find((line) => line.startsWith("RESULT "));
    expect(report).toBeDefined();
    return JSON.parse(report!.slice("RESULT ".length));
  }

  try {
    await Bun.write(join(folder, "fixture.wav"), bytes);
    await Bun.write(
      join(project, oldAudio),
      wrapNarrationPcm(new Uint8Array(48_000).fill(1)).bytes,
      {
        createPath: true,
      },
    );
    await Bun.write(join(project, "index.html"), source);
    await Bun.write(join(project, "narration.md"), "Привет мир.");
    const failed = await server("synthesize");
    expect(failed.status).toBe(422);
    expect(failed.failure).toContain("HTTP 503");
    expect(await Bun.file(join(project, "index.html")).text()).toBe(source);
    expect(failed.before.pending).toBeNull();

    const pending = failed.after.pending;
    expect(pending.message).toContain("HTTP 503");
    const beforeRetry = await Bun.file(join(project, pending.file)).bytes();
    expect(beforeRetry).toEqual(bytes);
    const retried = await server("retry-timing");
    const transcription = {
      model: "gemini-transcribe-1",
      mode: { type: "verbatim", timestamp_granularities: ["word"] },
      digest: createHash("sha256").update(beforeRetry).digest("hex"),
    };
    expect(failed.requests).toEqual([{ model: draft.model, text: "Привет мир." }, transcription]);
    expect(retried.requests).toEqual([transcription]);
    expect(retried.pid).not.toBe(failed.pid);
    expect(retried.before.pending).toEqual(pending);
    expect(retried.status).toBe(200);
    expect(await Bun.file(join(project, pending.file)).bytes()).toEqual(beforeRetry);
    expect(await Bun.file(join(project, "index.html")).text()).toContain(`src="${pending.file}"`);
    expect(retried.after.pending).toBeNull();
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}, 25_000);
