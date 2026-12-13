import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { api } from "../../src/api";
import { wrapNarrationPcm } from "../../src/features/narration/audio/wave";
import { post, speechResponse, waitForJob, withNarrationFixture, wordsResponse } from "./fixture";

test("recognizes a selected Gemini take with Gemini after switching to RouterAI", async () => {
  const recognition: string[] = [];
  const routerKey = process.env.ROUTERAI_API_KEY;
  process.env.ROUTERAI_API_KEY = "fixture-router-key";
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const request = new Request(input, init);
        if (request.url.includes("routerai.ru")) {
          recognition.push("RouterAI");
          return Response.json({ words: [{ word: "дальше", start: 0.1, end: 0.2 }] });
        }
        const payload = await request.json();
        if (payload.model === "gemini-transcribe-1") {
          recognition.push("Google Gemini");
          return wordsResponse(["Слово", "дальше"]);
        }
        return speechResponse();
      },
      { preconnect: fetch.preconnect },
    ),
  );
  try {
    await withNarrationFixture(async ({ folder, path }) => {
      const text = join(folder, "narration.md");
      const fragments = path.replace(/jobs$/, "fragments");
      await Bun.write(text, "Слово дальше.");
      const initial = await (await post(path, {})).json();
      await waitForJob(path, initial.id, "completed");
      const {
        fragments: [original],
      } = await (await api.request(fragments)).json();

      const settings = await api.request(path.replace(/jobs$/, "settings"), {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "custom",
          settings: { provider: "routerai", model: "x-ai/grok-voice-tts-1.0", voice: "eve" },
        }),
      });
      expect(settings.status).toBe(200);
      const {
        fragments: [changed],
      } = await (await api.request(fragments)).json();
      const selected = await api.request(`${fragments}/${changed.id}/selection`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ take: original.activeTake }),
      });
      expect(selected.status).toBe(200);
      const markup = join(folder, "index.html");
      await Bun.write(
        markup,
        (await Bun.file(markup).text()).replace(
          "</main>",
          '<section class="clip" data-start="0.5" data-duration="0.5" data-track-index="1" data-bestgen-cue="дальше"></section></main>',
        ),
      );

      const job = await (await post(`${fragments}/assemble`, {})).json();
      await waitForJob(path, job.id, "failed");
      expect(recognition).toEqual([]);
      const view = await (await api.request(path)).json();
      expect(view.jobs.find((entry: { id: string }) => entry.id === job.id)).toMatchObject({
        recognitionProviders: ["Google Gemini"],
      });
      const recording = await (await api.request(path.replace(/jobs$/, "pending"))).json();
      expect(recording.pending).toMatchObject({ recognitionProviders: ["Google Gemini"] });
      delete process.env.GEMINI_API_KEY;
      const denied = await post(path.replace(/jobs$/, "retry-timing"), {});
      expect(denied.status).toBe(422);
      expect(recognition).toEqual([]);
      expect(await denied.text()).toContain("Google Gemini");

      process.env.GEMINI_API_KEY = "fixture-narration-key";
      const synced = await post(path.replace(/jobs$/, "retry-timing"), {});
      expect(synced.status).toBe(200);
      expect(recognition).toEqual(["Google Gemini"]);
      expect((await post(path.replace(/jobs$/, "transcribe"), { mode: "words" })).status).toBe(200);
      expect(transport).toHaveBeenCalledTimes(2);
    });
  } finally {
    transport.mockRestore();
    if (routerKey === undefined) delete process.env.ROUTERAI_API_KEY;
    else process.env.ROUTERAI_API_KEY = routerKey;
  }
});

test("checks a mixed assembly by sending each take only to its original provider", async () => {
  const recognition: Array<[provider: string, bytes: number]> = [];
  const routerKey = process.env.ROUTERAI_API_KEY;
  process.env.ROUTERAI_API_KEY = "fixture-router-key";
  const routerWav = wrapNarrationPcm(new Uint8Array(96_000)).bytes;
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const request = new Request(input, init);
        if (request.url.endsWith("/audio/speech"))
          return new Response(routerWav, { headers: { "content-type": "audio/wav" } });
        if (request.url.endsWith("/audio/transcriptions")) {
          const file = (await request.formData()).get("file") as File;
          recognition.push(["RouterAI", file.size]);
          return Response.json({ words: [{ word: "Финал", start: 0.1, end: 0.2 }] });
        }
        const payload = await request.json();
        if (payload.model === "gemini-transcribe-1") {
          const audio = payload.input.find(({ type }: { type: string }) => type === "audio");
          recognition.push(["Google Gemini", Buffer.from(audio.data, "base64").length]);
          return wordsResponse(["Начало"]);
        }
        return speechResponse();
      },
      { preconnect: fetch.preconnect },
    ),
  );
  try {
    await withNarrationFixture(async ({ folder, path }) => {
      const fragments = path.replace(/jobs$/, "fragments");
      const extra = "Дополнение для самостоятельного фрагмента записи. ".repeat(11).trim();
      await Bun.write(join(folder, "narration.md"), `Начало. ${extra}\n\nФинал. ${extra}`);
      const first = await (await post(path, {})).json();
      await waitForJob(path, first.id, "completed");
      const original = (await (await api.request(fragments)).json()).fragments;
      expect(original).toHaveLength(2);
      const settings = await api.request(path.replace(/jobs$/, "settings"), {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "custom",
          settings: { provider: "routerai", model: "x-ai/grok-voice-tts-1.0", voice: "eve" },
        }),
      });
      expect(settings.status).toBe(200);
      const second = await (await post(path, { force: true })).json();
      await waitForJob(path, second.id, "completed");
      const {
        fragments: [changed],
      } = await (await api.request(fragments)).json();
      const selected = await api.request(`${fragments}/${changed.id}/selection`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ take: original[0].activeTake }),
      });
      expect({ status: selected.status, body: await selected.json() }).toMatchObject({
        status: 200,
      });
      const assembled = await (await post(`${fragments}/assemble`, {})).json();
      await waitForJob(path, assembled.id, "completed");

      const recording = await (await api.request(path.replace(/jobs$/, "pending"))).json();
      expect(recording).toMatchObject({
        recognitionProviders: ["Google Gemini", "RouterAI"],
        canTranscribe: true,
        hasTranscript: false,
      });
      const check = path.replace(/jobs$/, "transcribe");
      expect((await post(check, { mode: "words" })).status).toBe(422);
      expect(recognition).toEqual([]);
      expect((await post(check, { mode: "words", allowRecognition: true })).status).toBe(200);
      expect(recognition).toEqual([
        ["Google Gemini", 48_044],
        ["RouterAI", 96_044],
      ]);
      const cached = await (await api.request(path.replace(/jobs$/, "pending"))).json();
      expect(cached).toMatchObject({ recognitionProviders: [], hasTranscript: true });
    });
  } finally {
    transport.mockRestore();
    if (routerKey === undefined) delete process.env.ROUTERAI_API_KEY;
    else process.env.ROUTERAI_API_KEY = routerKey;
  }
});
