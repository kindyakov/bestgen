import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../src/api";
import { synthesizeSpeech } from "../src/features/narration/narration.service";
import { speechWords } from "../src/features/narration/speech-timing";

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

    const audio = new Uint8Array([1, 2, 3]);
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
    expect(await synthesizeSpeech("Фигура", transport)).toEqual(audio);
    expect(await speechWords(audio, transport)).toEqual(words);
  } finally {
    if (previous === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});
