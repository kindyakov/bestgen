import { expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../src/api";
import { wrapNarrationPcm } from "../src/features/narration/audio/wave";
test.each([
  {
    provider: "gemini",
    model: "gemini-3.8-flash-tts",
    voice: "Puck",
    url: "https://generativelanguage.googleapis.com/v1beta/interactions",
  },
  {
    provider: "polza",
    model: "openai/gpt-4o-mini-tts",
    voice: "coral",
    url: "https://polza.ai/api/v1/audio/speech",
  },
  {
    provider: "routerai",
    model: "x-ai/grok-voice-tts-1.0",
    voice: "sal",
    url: "https://routerai.ru/api/v1/audio/speech",
  },
  {
    provider: "routerai",
    model: "google/gemini-3.8-flash-tts",
    voice: "Kore",
    url: "https://routerai.ru/api/v1/audio/speech",
  },
] as const)(
  "$provider replays an exact sample locally after one confirmed request",
  async ({ url, ...settings }) => {
    const state = await mkdtemp(join(tmpdir(), "bestgen-narration-sample-"));
    const previous = process.env.BESTGEN_STATE_DIR;
    process.env.BESTGEN_STATE_DIR = state;
    const text = "Проверьте, как звучит этот голос.";
    const instructions = settings.model.startsWith("x-ai/")
      ? ""
      : "Медленно, с доброжелательной интонацией";
    const apiKey = "sample-fixture-key";
    const audio = wrapNarrationPcm(new Uint8Array(24_000)).bytes;
    const transport = spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(
        async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
          const request = new Request(input, init);
          expect(request.url).toBe(url);
          const payload = await request.json();
          if (settings.provider === "gemini") {
            expect(request.headers.get("x-goog-api-key")).toBe(apiKey);
            expect(payload).toMatchObject({
              model: settings.model,
              input: [
                {
                  content: [
                    { text, annotations: [{ type: "speech_metadata", style: instructions }] },
                  ],
                },
              ],
              generation_config: { speech_config: [{ voice: settings.voice }] },
            });
            return Response.json({
              status: "completed",
              steps: [
                {
                  type: "model_output",
                  content: [
                    {
                      type: "audio",
                      mime_type: "audio/wav",
                      data: Buffer.from(audio).toString("base64"),
                    },
                  ],
                },
              ],
            });
          }
          expect(request.headers.get("authorization")).toBe(`Bearer ${apiKey}`);
          expect(payload).toMatchObject({
            model: settings.model,
            voice: settings.voice,
            input: text,
          });
          if (settings.model.startsWith("google/")) {
            expect(payload).toMatchObject({
              provider: {
                options: { "google-ai-studio": { speech_metadata: { style: instructions } } },
              },
            });
          } else {
            expect(payload.instructions).toBe(instructions || undefined);
          }
          return new Response(audio, { headers: { "content-type": "audio/wav" } });
        },
        { preconnect: fetch.preconnect },
      ),
    );
    const play = async (overrides: object = {}) => {
      const response = await api.request("/narration/settings/sample", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...settings, text, instructions, apiKey, ...overrides }),
      });
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).not.toContain(apiKey);
      return JSON.parse(body);
    };
    try {
      expect(await play()).toMatchObject({ status: "confirmation-required" });
      expect(transport).not.toHaveBeenCalled();
      const [generated, parallel] = await Promise.all([
        play({ allowSynthesis: true }),
        play({ allowSynthesis: true }),
      ]);
      expect(generated).toMatchObject({ status: "ready", audioMime: "audio/wav" });
      expect(parallel).toMatchObject({ status: "ready", audioBase64: generated.audioBase64 });
      expect([generated.cached, parallel.cached]).toContain(false);
      const listing = await api.request("/narration/settings/samples");
      expect(listing.status).toBe(200);
      const listed = await listing.text();
      expect(listed).not.toContain(apiKey);
      expect(JSON.parse(listed).samples).toEqual([
        expect.objectContaining({
          provider: settings.provider,
          model: settings.model,
          voice: settings.voice,
          text,
          audioBase64: generated.audioBase64,
        }),
      ]);
      expect(await play({ apiKey: undefined })).toMatchObject({
        status: "ready",
        cached: true,
        audioBase64: generated.audioBase64,
      });
      expect(await play({ text: "Другой текст" })).toMatchObject({
        status: "confirmation-required",
      });
      expect(await play({ voice: "different-voice" })).toMatchObject({
        status: "confirmation-required",
      });
      expect(await play({ model: "different-model" })).toMatchObject({
        status: "confirmation-required",
      });
      if (instructions)
        expect(await play({ instructions: "Быстрее" })).toMatchObject({
          status: "confirmation-required",
        });
      expect(transport).toHaveBeenCalledTimes(1);
    } finally {
      transport.mockRestore();
      if (previous === undefined) delete process.env.BESTGEN_STATE_DIR;
      else process.env.BESTGEN_STATE_DIR = previous;
      await rm(state, { recursive: true, force: true });
    }
  },
);
