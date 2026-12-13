import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { api } from "../../src/api";
import { wrapNarrationPcm } from "../../src/features/narration/audio/wave";
import { createVoiceClips } from "../../src/features/narration/takes/voices";
import {
  composition,
  speechResponse,
  wordsResponse,
  post,
  waitForJob,
  withNarrationFixture,
} from "./fixture";

test("adding a pause to a paid clip saves the take and asks before recognizing it", async () => {
  const provider = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(speechResponse())
    .mockResolvedValue(wordsResponse(["First", "sentence", "Second", "sentence"]));
  try {
    await withNarrationFixture(async ({ folder, workspace, path }) => {
      const makeClip = (text: string) =>
        createVoiceClips(
          workspace,
          [{ id: "opening", text }],
          new AbortController().signal,
          fetch,
          folder,
        );
      expect(await makeClip("First sentence. Second sentence.")).toMatchObject([
        { id: "opening", duration: 1 },
      ]);
      const edited = "First sentence. [pause:1.5] Second sentence.";
      expect(await makeClip(edited)).toMatchObject([
        { id: "opening", error: expect.stringContaining("метки слов") },
      ]);
      expect(provider).toHaveBeenCalledTimes(1);
      const {
        jobs: [job],
      } = await (await api.request(path)).json();
      expect(job).toMatchObject({ status: "failed", pauseIssue: { canRecognize: true } });
      const resume = `${path}/${job.id}/resume`;
      expect((await (await post(resume, {})).json()).status).toBe("failed");
      expect(provider).toHaveBeenCalledTimes(1);
      expect((await post(resume, { allowPauseRecognition: true })).status).toBe(200);
      await waitForJob(path, job.id, "completed");
      const [clip] = await makeClip(edited);
      expect(clip).toMatchObject({ id: "opening" });
      expect("duration" in clip! && clip.duration).toBeCloseTo(2.5, 2);
      expect(provider).toHaveBeenCalledTimes(2);
    });
  } finally {
    provider.mockRestore();
  }
});

test("voice samples and recording recognition share the provider's two request slots", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let started = 0;
  let active = 0;
  let peak = 0;
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const { model } = await new Request(input, init).json();
        active++;
        peak = Math.max(peak, active);
        if (++started === 2) entered.resolve();
        await release.promise;
        active--;
        return model === "gemini-transcribe-1" ? wordsResponse(["First"]) : speechResponse();
      },
      { preconnect: fetch.preconnect },
    ),
  );
  try {
    await withNarrationFixture(async ({ path }) => {
      const form = new FormData();
      form.append("file", new File([wrapNarrationPcm(new Uint8Array(48_000)).bytes], "voice.wav"));
      const imported = await api.request(path.replace(/jobs$/, "import"), {
        method: "POST",
        body: form,
      });
      expect(imported.status).toBe(200);
      const sample = (text: string) =>
        post("/narration/settings/sample", {
          provider: "gemini",
          model: "gemini-3.8-flash-tts",
          voice: "Puck",
          text,
          allowSynthesis: true,
        });
      const samples = [sample("First sample."), sample("Second sample.")];
      await entered.promise;
      const recognition = post(path.replace(/jobs$/, "transcribe"), {
        mode: "text",
        allowRecognition: true,
      });
      await Bun.sleep(100);
      release.resolve();
      expect((await Promise.all([...samples, recognition])).map(({ status }) => status)).toEqual([
        200, 200, 200,
      ]);
      expect(started).toBe(3);
      expect(peak).toBe(2);
    });
  } finally {
    release.resolve();
    transport.mockRestore();
  }
});

test("removing a pause from an existing clip keeps both recorded fragments", async () => {
  const provider = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(async () => speechResponse(), { preconnect: fetch.preconnect }),
  );
  try {
    await withNarrationFixture(async ({ folder, workspace }) => {
      const makeClip = (text: string) =>
        createVoiceClips(
          workspace,
          [{ id: "opening", text }],
          new AbortController().signal,
          fetch,
          folder,
        );
      const [original] = await makeClip("First sentence. [pause:1.5] Second sentence.");
      expect("duration" in original! && original.duration).toBeCloseTo(3.5, 2);
      expect(provider).toHaveBeenCalledTimes(2);
      const [edited] = await makeClip("First sentence. Second sentence.");
      expect("duration" in edited! && edited.duration).toBeCloseTo(2, 2);
      expect(provider).toHaveBeenCalledTimes(2);
      const [moved] = await makeClip("[pause:0.5] First sentence. Second sentence.");
      expect("duration" in moved! && moved.duration).toBeCloseTo(2.5, 2);
      expect(provider).toHaveBeenCalledTimes(2);
    });
  } finally {
    provider.mockRestore();
  }
});

test("checks only with consent and reuses timestamped recognition for discrepancies", async () => {
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const { model } = await new Request(input, init).json();
        return model === "gemini-transcribe-1"
          ? wordsResponse(["Глава", "19", "глава", "закончена"])
          : speechResponse();
      },
      { preconnect: fetch.preconnect },
    ),
  );
  try {
    await withNarrationFixture(async ({ folder, path }) => {
      await Bun.write(join(folder, "narration.md"), "Глава 18 успешно закончена.");
      const job = await post(path, {});
      await waitForJob(path, (await job.json()).id, "completed");
      const check = path.replace(/jobs$/, "transcribe");
      expect((await post(check, { mode: "words" })).status).toBe(422);
      expect(transport).toHaveBeenCalledTimes(1);
      const approved = await post(check, { mode: "words", allowRecognition: true });
      expect(approved.status).toBe(200);
      const checked = await approved.json();
      expect(checked.discrepancies).toEqual([
        expect.objectContaining({ kind: "number", expected: "18", actual: "19", start: 0.1 }),
        expect.objectContaining({ kind: "repeated", actual: "глава", start: 0.2 }),
        expect.objectContaining({ kind: "missing", expected: "успешно", start: 0.3 }),
      ]);
      const reopened = await post("/projects/open", { folder });
      const { projectId } = await reopened.json();
      const pending = await api.request(`/projects/${projectId}/narration/pending`);
      expect((await pending.json()).hasTranscript).toBe(true);
      const cached = await post(`/projects/${projectId}/narration/transcribe`, { mode: "words" });
      expect(await cached.json()).toEqual(checked);
      expect(transport).toHaveBeenCalledTimes(2);
    });
  } finally {
    transport.mockRestore();
  }
});

test("synchronizes a longer middle take using cached timing for the adjacent takes", async () => {
  const firstTake = wrapNarrationPcm(new Uint8Array(48_000)).bytes;
  const middleTake = wrapNarrationPcm(new Uint8Array(96_000)).bytes;
  const updatedTake = wrapNarrationPcm(new Uint8Array(144_000)).bytes;
  const lastTake = wrapNarrationPcm(new Uint8Array(192_000)).bytes;
  const parts = [
    ["Начало главы", firstTake],
    ["Главная мысль", middleTake],
    ["Итог урока", lastTake],
  ] as const;
  const recognizedSizes: number[] = [];
  let newMiddle = false;
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const { model, input: content } = await new Request(input, init).json();
        if (model === "gemini-transcribe-1") {
          const size = Buffer.from(
            content.find(({ type }: { type: string }) => type === "audio").data,
            "base64",
          ).length;
          recognizedSizes.push(size);
          const phrase =
            parts.find(([, bytes]) => bytes.length === size)?.[0] ??
            (size === updatedTake.length ? "Главная мысль" : "");
          return wordsResponse(["Вступление", ...phrase.split(" ")]);
        }
        const inputText = JSON.stringify(content);
        const part = parts.find(([phrase]) => inputText.includes(phrase));
        expect(part).toBeDefined();
        return speechResponse(newMiddle && part?.[0] === "Главная мысль" ? updatedTake : part![1]);
      },
      { preconnect: fetch.preconnect },
    ),
  );
  try {
    await withNarrationFixture(async ({ folder, path }) => {
      const fragmentsPath = path.replace(/jobs$/, "fragments");
      await Bun.write(
        join(folder, "narration.md"),
        parts
          .map(
            ([phrase]) =>
              phrase + ". " + "Дополнение для самостоятельного фрагмента записи. ".repeat(9).trim(),
          )
          .join("\n\n"),
      );
      await Bun.write(
        join(folder, "index.html"),
        composition
          .replace('data-duration="1"', 'data-duration="7"')
          .replace(
            "</main>",
            [
              '<section id="first" class="clip" data-start="0" data-duration="1" data-track-index="0"></section>',
              '<section id="middle" class="clip" data-start="1" data-duration="2" data-track-index="0" data-bestgen-cue="Главная мысль"></section>',
              '<section id="last" class="clip" data-start="3" data-duration="4" data-track-index="0" data-bestgen-cue="Итог урока"></section>',
              '<section id="manual" class="clip" data-start="0.5" data-duration="0.4" data-track-index="1" data-bestgen-pinned="true"></section>',
              "</main>",
            ].join(""),
          ),
      );
      const initial = await post(path, { allowTimingRecognition: true });
      await waitForJob(path, (await initial.json()).id, "completed");
      expect(recognizedSizes.toSorted((left, right) => left - right)).toEqual([
        firstTake.length,
        middleTake.length,
        lastTake.length,
      ]);
      const published = await Bun.file(join(folder, "index.html")).text();
      const { fragments } = await (await api.request(fragmentsPath)).json();
      expect(fragments).toHaveLength(3);
      const middle = fragments[1];
      newMiddle = true;
      const next = await post(`${fragmentsPath}/${middle.id}/takes`, { mode: "new" });
      await waitForJob(path, (await next.json()).id, "completed");
      const alternate = (await (await api.request(fragmentsPath)).json()).fragments[1].takes.find(
        ({ id }: { id: string }) => id !== middle.activeTake,
      );
      async function select(take: string) {
        const selected = await api.request(`${fragmentsPath}/${middle.id}/selection`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ take }),
        });
        expect(selected.status).toBe(200);
      }
      await select(alternate.id);
      const assembly = await post(`${fragmentsPath}/assemble`, {});
      const { id } = await assembly.json();
      await waitForJob(path, id, "failed");
      expect(await Bun.file(join(folder, "index.html")).text()).toBe(published);
      expect(recognizedSizes).toHaveLength(3);
      await select(middle.activeTake);
      const stale = await post(path.replace(/jobs$/, "retry-timing"), {});
      expect(stale.status).toBe(422);
      expect(await Bun.file(join(folder, "index.html")).text()).toBe(published);
      expect(recognizedSizes).toHaveLength(3);
      await select(alternate.id);
      await post(`${path}/${id}/resume`, { allowTimingRecognition: true });
      await waitForJob(path, id, "completed");
      expect(recognizedSizes).toHaveLength(4);
      expect(recognizedSizes.at(-1)).toBe(updatedTake.length);
      const updated = await Bun.file(join(folder, "index.html")).text();
      expect(updated).toMatch(/id="first"[^>]*data-duration="1\.1"/);
      const middleDuration = updated.match(
        /id="middle"[^>]*data-start="1\.1"[^>]*data-duration="([^"]+)"/,
      )?.[1];
      expect(Number(middleDuration)).toBeCloseTo(3, 10);
      expect(updated).toMatch(/id="last"[^>]*data-start="4\.1"/);
      expect(updated).toMatch(/id="manual"[^>]*data-start="0\.5"[^>]*data-duration="0\.4"/);
      const check = await post(path.replace(/jobs$/, "transcribe"), { mode: "words" });
      expect(check.status).toBe(200);
      expect(transport).toHaveBeenCalledTimes(8);
    });
  } finally {
    transport.mockRestore();
  }
});

test("reassembles a saved take with an exact internal pause after explicit recognition consent", async () => {
  const requests: string[] = [];
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (url: string | URL | Request, init?: RequestInit) => {
        const body = url instanceof Request ? await url.text() : String(init?.body);
        requests.push(body);
        if (body.includes("gemini-transcribe-1")) {
          return Response.json({
            status: "completed",
            steps: [
              {
                type: "model_output",
                content: [
                  {
                    type: "text",
                    text: "Слово дальше.",
                    annotations: [
                      {
                        type: "word_info",
                        text: "Слово",
                        start_offset: "0.1s",
                        end_offset: "0.4s",
                      },
                      {
                        type: "word_info",
                        text: "дальше",
                        start_offset: "0.5s",
                        end_offset: "0.9s",
                      },
                    ],
                  },
                ],
              },
            ],
          });
        }
        return speechResponse();
      },
      { preconnect: fetch.preconnect },
    ),
  );
  try {
    await withNarrationFixture(async ({ folder, path }) => {
      const textPath = join(folder, "narration.md");
      await Bun.write(textPath, "Слово дальше.");
      const first = await (await post(path, {})).json();
      await waitForJob(path, first.id, "completed");
      const previous = await Bun.file(join(folder, "index.html")).text();
      await Bun.write(textPath, "Слово [pause:1.5] дальше.");
      const plan = await (await post(`${path}/plan`, {})).json();
      expect(plan).toMatchObject({ readyFragments: 1, newFragments: 0 });
      const pending = await (await post(path, {})).json();
      await waitForJob(path, pending.id, "failed");
      expect(await Bun.file(join(folder, "index.html")).text()).toBe(previous);
      expect(requests).toHaveLength(1);
      const approved = await post(`${path}/${pending.id}/resume`, { allowPauseRecognition: true });
      expect({ status: approved.status, ...(await approved.json()) }).toMatchObject({
        status: "queued",
      });
      await waitForJob(path, pending.id, "completed");
      const audio = await (await api.request(`${path}/${pending.id}/audio`)).arrayBuffer();
      expect(audio.byteLength).toBe(120_044);
      expect(requests).toHaveLength(2);
      expect(await Bun.file(textPath).text()).toBe("Слово [pause:1.5] дальше.");
    });
  } finally {
    transport.mockRestore();
  }
});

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
