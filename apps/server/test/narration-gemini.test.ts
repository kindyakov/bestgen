import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api as studio } from "../src/api";
import { checkNarrationSettings } from "../src/features/narration/narration.service";
import { wrapNarrationPcm } from "../src/features/narration/narration-wave";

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

test("Google Gemini speaks Cyrillic with separate style and returns a playable WAV", async () => {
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
              { type: "audio", mime_type: "audio/l16;rate=24000", data: pcm.toString("base64") },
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
  expect(bytes.subarray(44)).toEqual(pcm);
});

test("Google Gemini preserves the active narration and retries only timing from the saved WAV", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-gemini-timing-"));
  const previousState = process.env.BESTGEN_STATE_DIR;
  const previousKey = process.env.GEMINI_API_KEY;
  const previousProvider = process.env.BESTGEN_TTS_PROVIDER;
  const previousFetch = globalThis.fetch;
  process.env.BESTGEN_STATE_DIR = join(folder, "state");
  process.env.GEMINI_API_KEY = draft.apiKey;
  process.env.BESTGEN_TTS_PROVIDER = "gemini";
  const project = join(folder, "project");
  const oldAudio = "assets/narration/older.wav";
  const source = `<!doctype html><main id="main" data-composition-id="main" data-width="320" data-height="180" data-duration="1">
    <div id="intro" class="clip" data-bestgen-cue="Привет мир" data-start="0" data-duration="1" data-track-index="1"></div>
    <audio id="bestgen-narration" src="${oldAudio}" data-start="0" data-duration="1" data-track-index="2"></audio>
  </main>`;
  const { bytes } = wrapNarrationPcm(new Uint8Array(48_000));
  let tts = 0;
  let asr = 0;
  let inputAudio: string | undefined;
  globalThis.fetch = transport(async (request) => {
    expect(request.url).toBe(`${api}/interactions`);
    const body = await request.json();
    if (body.model === draft.model) {
      tts++;
      expect(body.input[0].content[0].text).toBe("Привет мир.");
      return Response.json({
        status: "completed",
        steps: [
          {
            type: "model_output",
            content: [
              {
                type: "audio",
                mime_type: "audio/wav",
                data: Buffer.from(bytes).toString("base64"),
              },
            ],
          },
        ],
      });
    }
    expect(body.model).toBe("gemini-transcribe-1");
    expect(body.generation_config.transcription_config.mode).toEqual({
      type: "verbatim",
      timestamp_granularities: ["word"],
    });
    asr++;
    const data = body.input[0].data as string;
    expect(typeof data).toBe("string");
    if (asr === 1) {
      inputAudio = data;
      return Response.json({ error: { message: draft.apiKey } }, { status: 503 });
    }
    expect(data).toBe(inputAudio!);
    return Response.json({
      status: "completed",
      steps: [
        {
          type: "model_output",
          content: [
            {
              type: "text",
              text: "Привет мир.",
              annotations: [
                { type: "word_info", text: "Привет", start_offset: "0.100s", end_offset: "0.300s" },
                { type: "word_info", text: "мир.", start_offset: "0.400s", end_offset: "0.900s" },
              ],
            },
          ],
        },
      ],
    });
  });
  const open = async () => {
    const response = await studio.request("/projects/open", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ folder: project }),
    });
    expect(response.status).toBe(200);
    return (await response.json()).projectId as string;
  };
  try {
    await Bun.write(join(project, oldAudio), bytes, { createPath: true });
    await Bun.write(join(project, "index.html"), source);
    await Bun.write(join(project, "narration.md"), "Привет мир.");
    const first = `/projects/${await open()}/narration`;
    const failed = await studio.request(`${first}/synthesize`, { method: "POST" });
    expect(failed.status).toBe(422);
    const failure = await failed.text();
    expect(failure).toContain("HTTP 503");
    expect(failure).not.toContain(draft.apiKey);
    expect(await Bun.file(join(project, "index.html")).text()).toBe(source);

    const reopened = `/projects/${await open()}/narration`;
    const { pending } = await (await studio.request(`${reopened}/pending`)).json();
    expect(pending.message).toContain("HTTP 503");
    const beforeRetry = await Bun.file(join(project, pending.file)).bytes();
    expect(Buffer.from(beforeRetry).toString("base64")).toBe(inputAudio!);
    const retried = await studio.request(`${reopened}/retry-timing`, { method: "POST" });
    expect(retried.status).toBe(200);
    expect(await Bun.file(join(project, pending.file)).bytes()).toEqual(beforeRetry);
    expect(await Bun.file(join(project, "index.html")).text()).toContain(`src="${pending.file}"`);
    expect((await (await studio.request(`${reopened}/pending`)).json()).pending).toBeNull();
    expect([tts, asr]).toEqual([1, 2]);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousState === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = previousState;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    if (previousProvider === undefined) delete process.env.BESTGEN_TTS_PROVIDER;
    else process.env.BESTGEN_TTS_PROVIDER = previousProvider;
    await rm(folder, { recursive: true, force: true });
  }
});
