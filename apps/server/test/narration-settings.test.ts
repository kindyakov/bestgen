import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../src/api";
import { checkNarrationSettings } from "../src/features/narration/providers/check";
import { synthesizeSpeech } from "../src/features/narration/providers/synthesis";
import { wrapNarrationPcm } from "../src/features/narration/audio/wave";
import { speechWords } from "../src/features/narration/timing/cues";
import { fixtureMp3 } from "./speech-fixture";

let isolatedState: string;
let previousState: string | undefined;
beforeEach(async () => {
  previousState = process.env.BESTGEN_STATE_DIR;
  isolatedState = await mkdtemp(join(tmpdir(), "bestgen-narration-state-"));
  process.env.BESTGEN_STATE_DIR = isolatedState;
});
afterEach(async () => {
  if (previousState === undefined) delete process.env.BESTGEN_STATE_DIR;
  else process.env.BESTGEN_STATE_DIR = previousState;
  await rm(isolatedState, { recursive: true, force: true });
});

test("saved narration settings apply to speech and timing without returning provider keys", async () => {
  const directory = await mkdtemp(join(tmpdir(), "bestgen-narration-"));
  const previous = process.env.BESTGEN_STATE_DIR;
  process.env.BESTGEN_STATE_DIR = directory;
  const path = "/narration/settings";
  const save = (body: object, origin?: string) =>
    api.request(path, {
      method: "PUT",
      headers: { "content-type": "application/json", ...(origin && { origin }) },
      body: JSON.stringify(body),
    });
  try {
    const polza = {
      provider: "polza",
      apiKey: "test-polza-key",
      model: "test/model",
      voice: "test-voice",
    };
    expect((await save(polza, "https://example.com")).status).toBe(403);
    expect((await save({ ...polza, provider: "other" })).status).toBe(400);
    const saved = await save(polza);
    expect(saved.status).toBe(200);
    expect(await saved.text()).not.toContain(polza.apiKey);
    expect(
      (await save({ provider: "routerai", model: "", voice: "", apiKey: "test-router-key" }))
        .status,
    ).toBe(200);
    expect((await save({ provider: "polza", model: polza.model, voice: polza.voice })).status).toBe(
      200,
    );
    const settings = await api.request(path);
    expect(settings.headers.get("cache-control")).toBe("no-store");
    const body = await settings.text();
    expect(body).not.toContain(polza.apiKey);
    expect(body).not.toContain("test-router-key");
    expect(JSON.parse(body)).toMatchObject({
      provider: "polza",
      providers: { polza: { hasKey: true, model: polza.model, voice: polza.voice } },
    });

    const audio = fixtureMp3();
    const words = [{ word: "Фигура", start: 0, end: 0.3 }];
    const transport = Object.assign(
      async (input: Parameters<typeof fetch>[0]) => {
        expect(input).toBeInstanceOf(Request);
        const request = input as Request;
        expect(request.headers.get("authorization")).toBe(`Bearer ${polza.apiKey}`);
        if (request.url === "https://polza.ai/api/v1/audio/speech") {
          expect(await request.json()).toMatchObject({ model: polza.model, voice: polza.voice });
          return new Response(audio, { headers: { "content-type": "audio/mpeg" } });
        }
        expect(request.url).toBe("https://polza.ai/api/v1/audio/transcriptions");
        return Response.json({ words });
      },
      { preconnect: fetch.preconnect },
    );
    expect(await synthesizeSpeech("Фигура", transport)).toEqual({
      bytes: audio,
      extension: "mp3",
      duration: expect.any(Number),
    });
    expect(await speechWords(audio, transport)).toEqual(words);

    const draft = { provider: "routerai", model: "test/qwen", voice: "test-qwen-voice" } as const;
    const sample = fixtureMp3();
    const check = (apiKey?: string, status = 200, includeAudio?: boolean) => {
      const fetcher = Object.assign(
        async (input: Parameters<typeof fetch>[0]) => {
          expect(input).toBeInstanceOf(Request);
          const request = input as Request;
          expect(request.url).toBe("https://routerai.ru/api/v1/audio/speech");
          expect(request.headers.get("authorization")).toBe(
            `Bearer ${apiKey ?? "test-router-key"}`,
          );
          expect(await request.json()).toMatchObject({ model: draft.model, voice: draft.voice });
          return new Response(status === 200 ? sample : null, { status });
        },
        { preconnect: fetch.preconnect },
      );
      return checkNarrationSettings(
        { ...draft, apiKey, includeAudio },
        new AbortController().signal,
        fetcher,
      );
    };
    expect(await check()).toEqual({ model: draft.model, voice: draft.voice });
    expect(await check("draft-key")).toEqual({ model: draft.model, voice: draft.voice });
    expect(await check("draft-key", 200, true)).toEqual({
      model: draft.model,
      voice: draft.voice,
      audioBase64: Buffer.from(sample).toString("base64"),
      audioMime: "audio/mpeg",
    });
    await expect(check("bad-key", 401)).rejects.toThrow("HTTP 401");
    await expect(
      checkNarrationSettings({ ...draft, voice: "" }, new AbortController().signal),
    ).rejects.toThrow("Укажите голос");
    expect(await (await api.request(path)).text()).toBe(body);
    expect(
      (
        await api.request(`${path}/check`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: "https://example.com" },
          body: JSON.stringify(draft),
        })
      ).status,
    ).toBe(403);
  } finally {
    for (const provider of ["routerai", "polza"])
      await save({ provider, model: "", voice: "", removeKey: true });
    if (previous === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

test.each(["google/gemini-3.8-flash-lite-tts", "fixture/other-model"])(
  "RouterAI voice samples wrap raw PCM as playable WAV for %s",
  async (model) => {
    const draft = {
      provider: "routerai",
      model,
      voice: "Orus",
      apiKey: "fixture-key",
      includeAudio: true,
    } as const;
    const pcm = new Uint8Array((24_000 * 2) / 4);
    pcm.set([0, 0, 128, 1, 0, 255]);
    let requestBody: unknown;
    const fetcher = Object.assign(
      async (input: Parameters<typeof fetch>[0]) => {
        const request = input as Request;
        expect(request.url).toBe("https://routerai.ru/api/v1/audio/speech");
        requestBody = await request.json();
        return new Response(pcm, { headers: { "Content-Type": "audio/pcm" } });
      },
      { preconnect: fetch.preconnect },
    );

    const sample = await checkNarrationSettings(draft, new AbortController().signal, fetcher);
    expect(requestBody).toMatchObject({ model: draft.model, voice: draft.voice });
    expect(requestBody).not.toHaveProperty("response_format");
    expect(sample).toMatchObject({
      model: draft.model,
      voice: draft.voice,
      audioMime: "audio/wav",
    });
    const wav = Buffer.from(sample.audioBase64 ?? "", "base64");
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(24_000);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.readUInt32LE(40)).toBe(pcm.length);
    expect(wav.subarray(44)).toEqual(Buffer.from(pcm));
  },
);

test("voice samples identify WAV bytes and reject successful responses without audio", async () => {
  const draft = {
    provider: "routerai",
    model: "fixture/tts",
    voice: "fixture-voice",
    apiKey: "fixture-key",
    includeAudio: true,
  } as const;
  const { bytes } = wrapNarrationPcm(new Uint8Array(24_000));
  const check = (response: Response) =>
    checkNarrationSettings(
      draft,
      new AbortController().signal,
      Object.assign(async () => response, { preconnect: fetch.preconnect }),
    );

  expect(
    await check(new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } })),
  ).toMatchObject({ audioMime: "audio/wav", audioBase64: Buffer.from(bytes).toString("base64") });
  await expect(check(Response.json({ error: "fixture" }))).rejects.toThrow(
    "нераспознанную аудиозапись",
  );
});
