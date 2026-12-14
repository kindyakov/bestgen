import { expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { api } from "../../src/api";
import { wrapNarrationPcm } from "../../src/features/narration/audio/wave";
import { speechResponse, post, waitForJob, withNarrationFixture } from "./fixture";

test("keeps a second take available without changing the published recording until assembly", async () => {
  const alternateAudio = wrapNarrationPcm(new Uint8Array(96_000)).bytes;
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(() => Promise.resolve(speechResponse()), { preconnect: fetch.preconnect }),
  );
  try {
    await withNarrationFixture(async ({ folder, path }) => {
      const fragmentsPath = path.replace(/jobs$/, "fragments");
      const initial = await post(path, {});
      await waitForJob(path, (await initial.json()).id, "completed");
      const current = await api.request(fragmentsPath);
      expect(current.status).toBe(200);
      const {
        fragments: [first],
      } = await current.json();
      expect(first).toMatchObject({
        text: "Первый текст диктора.",
        status: "ready",
        start: 0,
        end: 1,
        takes: [{ provider: "gemini", voice: "Kore", duration: 1, compatible: true }],
      });
      const published = await Bun.file(join(folder, "index.html")).text();
      transport.mockResolvedValueOnce(speechResponse(alternateAudio));
      const makeTake = await post(`${fragmentsPath}/${first.id}/takes`, { mode: "new" });
      expect(makeTake.status).toBe(200);
      await waitForJob(path, (await makeTake.json()).id, "completed");
      const {
        fragments: [second],
      } = await (await api.request(fragmentsPath)).json();
      expect(second.takes).toHaveLength(2);
      expect(second.activeTake).toBe(first.activeTake);
      expect(await Bun.file(join(folder, "index.html")).text()).toBe(published);
      const alternate = second.takes.find(({ id }: { id: string }) => id !== first.activeTake);
      const audio = await api.request(`${fragmentsPath}/${first.id}/takes/${alternate.id}/audio`);
      expect(new Uint8Array(await audio.arrayBuffer())).toEqual(alternateAudio);
      const range = await api.request(`${fragmentsPath}/${first.id}/takes/${alternate.id}/audio`, {
        headers: { Range: "bytes=0-3" },
      });
      expect(range.status).toBe(206);
      expect(await range.text()).toBe("RIFF");
      const select = await api.request(`${fragmentsPath}/${first.id}/selection`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ take: alternate.id }),
      });
      expect(select.status).toBe(200);
      expect((await select.json()).fragments[0].activeTake).toBe(alternate.id);
      const authored =
        '<section class="clip" data-start="0.35" data-duration="0.65" data-track-index="1" data-bestgen-pinned="true" data-bestgen-cue="Первый текст диктора."></section>';
      await Bun.write(
        join(folder, "index.html"),
        published
          .replace(
            'id="bestgen-narration"',
            'id="bestgen-narration" data-bestgen-timing="assets/narration/previous.timing.json"',
          )
          .replace("</main>", authored + "</main>"),
      );
      const assembly = await post(`${fragmentsPath}/assemble`, {});
      expect(assembly.status).toBe(200);
      await waitForJob(path, (await assembly.json()).id, "completed");
      const rebuilt = await (await api.request(fragmentsPath)).json();
      expect(rebuilt.fragments[0]).toMatchObject({ activeTake: alternate.id, end: 2, duration: 2 });
      const localized = await Bun.file(join(folder, "index.html")).text();
      expect(localized).toContain(authored);
      expect(localized).not.toContain("data-bestgen-timing");
      const duplicate = await post(path.replace(/\/narration\/jobs$/, "/variants"), {
        mode: "duplicate",
        name: "Копия с двумя дублями",
      });
      expect(duplicate.status).toBe(200);
      const copyFolder = (await duplicate.json()).folder;
      const moved = join(folder, "..", "moved");
      await rename(copyFolder, moved);
      const reopen = await post("/projects/open", { folder: moved });
      expect(reopen.status).toBe(200);
      const copiedPath = `/projects/${(await reopen.json()).projectId}/narration/fragments`;
      const copied = await (await api.request(copiedPath)).json();
      expect(copied).toEqual(rebuilt);
      const copiedAudio = await api.request(
        `${copiedPath}/${first.id}/takes/${alternate.id}/audio`,
      );
      expect(new Uint8Array(await copiedAudio.arrayBuffer())).toEqual(alternateAudio);
      expect(transport).toHaveBeenCalledTimes(2);

      const settings = await api.request(fragmentsPath.replace(/fragments$/, "settings"), {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "custom",
          settings: { provider: "gemini", model: "gemini-3.8-flash-tts", voice: "Puck" },
        }),
      });
      expect(settings.status).toBe(200);
      const {
        fragments: [changedVoice],
      } = await (await api.request(fragmentsPath)).json();
      expect(changedVoice.takes).toContainEqual(
        expect.objectContaining({ id: alternate.id, compatible: true, settingsMatch: false }),
      );
      expect(JSON.stringify(changedVoice)).not.toContain("fixture-narration-key");
      const repeat = await post(`${fragmentsPath}/${changedVoice.id}/takes`, {
        mode: "new",
        originalTake: alternate.id,
      });
      expect(repeat.status).toBe(200);
      await waitForJob(path, (await repeat.json()).id, "completed");
      expect(transport).toHaveBeenCalledTimes(3);
      const request = transport.mock.calls.at(-1)?.[0];
      expect(request).toBeInstanceOf(Request);
      expect(await (request as Request).json()).toMatchObject({
        generation_config: { speech_config: [{ voice: "Kore" }] },
      });
    });
  } finally {
    transport.mockRestore();
  }
}, 30_000); // Includes four jobs on disk and reopening a copied project.

test("reuses unchanged pronunciation and keeps the published audio when the middle fragment fails", async () => {
  const paragraphs = [
    "Первый абзац описывает исходные данные для работы.",
    "Средний абзац объясняет запуск сервиса и подключение. Kubernetes.",
    "Последний абзац подводит итог полученным результатам.",
  ].map((text) => `${text} ${"Автор объясняет каждый шаг и приводит пример. ".repeat(9).trim()}`);
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(() => Promise.resolve(speechResponse()), { preconnect: fetch.preconnect }),
  );
  try {
    await withNarrationFixture(async ({ folder, path }) => {
      await Bun.write(join(folder, "narration.md"), paragraphs.join("\n\n"));
      const fragmentsPath = path.replace(/jobs$/, "fragments");
      const dictionaryPath = path.replace(/jobs$/, "settings/pronunciation");
      const setDictionary = (entries: { word: string; pronunciation: string }[]) =>
        api.request(dictionaryPath, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ entries }),
        });
      const getFragments = async () => (await (await api.request(fragmentsPath)).json()).fragments;
      const initial = await post(path, {});
      await waitForJob(path, (await initial.json()).id, "completed");
      const [first, middle, last] = await getFragments();
      expect(transport).toHaveBeenCalledTimes(3);

      expect(
        (await setDictionary([{ word: "Kubernetes", pronunciation: "Кубернетес" }])).status,
      ).toBe(200);
      const [, changed] = await getFragments();
      expect(changed).toMatchObject({
        status: "changed",
        text: middle.text,
        synthesisText: expect.stringContaining("Кубернетес"),
        takes: [{ id: middle.activeTake, compatible: false }],
      });
      const reject = await api.request(`${fragmentsPath}/${changed.id}/selection`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ take: middle.activeTake }),
      });
      expect(reject.status).toBe(422);
      expect((await post(`${fragmentsPath}/assemble`, {})).status).toBe(422);
      expect(transport).toHaveBeenCalledTimes(3);

      const previous = await Bun.file(join(folder, "index.html")).text();
      transport.mockResolvedValueOnce(Response.json({ error: "fixture" }, { status: 403 }));
      const failed = await post(path, {});
      await waitForJob(path, (await failed.json()).id, "failed");
      expect(await Bun.file(join(folder, "index.html")).text()).toBe(previous);
      expect(transport).toHaveBeenCalledTimes(4);
      const regenerate = await post(`${fragmentsPath}/${changed.id}/takes`, { mode: "reuse" });
      expect(regenerate.status).toBe(200);
      await waitForJob(path, (await regenerate.json()).id, "completed");
      const regenerated = await getFragments();
      expect(regenerated.map(({ activeTake }: { activeTake: string }) => activeTake)).toEqual([
        first.activeTake,
        expect.any(String),
        last.activeTake,
      ]);
      expect(regenerated[1].activeTake).not.toBe(middle.activeTake);
      expect(transport).toHaveBeenCalledTimes(5);

      const resume = await post(path, {});
      await waitForJob(path, (await resume.json()).id, "completed");
      expect((await setDictionary([])).status).toBe(200);
      const restored = await getFragments();
      expect(restored.map(({ activeTake }: { activeTake: string }) => activeTake)).toEqual([
        first.activeTake,
        middle.activeTake,
        last.activeTake,
      ]);
      const reuse = await post(`${fragmentsPath}/${middle.id}/takes`, {
        mode: "reuse",
        originalTake: middle.activeTake,
      });
      await waitForJob(path, (await reuse.json()).id, "completed");
      const assembly = await post(`${fragmentsPath}/assemble`, {});
      await waitForJob(path, (await assembly.json()).id, "completed");
      expect(transport).toHaveBeenCalledTimes(5);
    });
  } finally {
    transport.mockRestore();
  }
});

test("variant pronunciation overrides the studio dictionary and changes only the affected take", async () => {
  const spoken: string[] = [];
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (url: string | URL | Request, init?: RequestInit) => {
        spoken.push(url instanceof Request ? await url.text() : String(init?.body));
        return speechResponse();
      },
      { preconnect: fetch.preconnect },
    ),
  );
  try {
    await withNarrationFixture(async ({ folder, path }) => {
      const text = [
        "Первый абзац с [whispers] важным понятием. ".repeat(13).trim(),
        "Во втором абзаце используется Kubernetes. ".repeat(13).trim(),
      ].join("\n\n");
      await Bun.write(join(folder, "narration.md"), text);
      async function dictionary(endpoint: string, pronunciation: string) {
        const entries = [{ word: "Kubernetes", pronunciation }];
        const response = await api.request(endpoint, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ entries }),
        });
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ entries });
      }
      await dictionary("/narration/settings/pronunciation", "Кубернетес");
      const initial = await (await post(path, {})).json();
      await waitForJob(path, initial.id, "completed");
      expect(spoken).toHaveLength(2);
      expect(spoken.some((part) => part.includes("Кубернетес"))).toBe(true);
      expect(
        spoken.some((part) => part.includes("[whispers]") || part.includes("<whispers>")),
      ).toBe(true);
      await dictionary(path.replace(/\/jobs$/, "/settings/pronunciation"), "Кубернэтэс");
      const plan = await (await post(`${path}/plan`, {})).json();
      expect(plan).toMatchObject({ readyFragments: 1, newFragments: 1 });
      const modified = await (await post(path, { speed: 1 })).json();
      await waitForJob(path, modified.id, "completed");
      expect(spoken).toHaveLength(3);
      expect(spoken[2]).toContain("Кубернэтэс");
      expect(await Bun.file(join(folder, "narration.md")).text()).toBe(text);
    });
  } finally {
    transport.mockRestore();
  }
});

test("duplication waits for publication before capturing composition and narration history", async () => {
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(async () => speechResponse(), { preconnect: fetch.preconnect }),
  );
  try {
    await withNarrationFixture(async ({ folder, path }) => {
      const job = await (await post(path, {})).json();
      await waitForJob(path, job.id, "completed");
      const source = join(folder, "index.html");
      const transaction = new Database(join(folder, ".bestgen-file-transaction.lock"));
      transaction.run("BEGIN IMMEDIATE");
      let responded = false;
      const duplicate = Promise.resolve(
        post(path.replace(/\/narration\/jobs$/, "/variants"), {
          mode: "duplicate",
          name: "Копия после публикации",
        }),
      ).then((response) => {
        responded = true;
        return response;
      });
      try {
        await Bun.sleep(200);
        expect(responded).toBe(false);
        await Bun.write(
          source,
          (await Bun.file(source).text()).replace(
            "</main>",
            "<!-- committed together with the narration metadata --></main>",
          ),
        );
      } finally {
        transaction.close();
        await duplicate;
      }
      const response = await duplicate;
      expect(response.status).toBe(200);
      const copy = await response.json();
      expect(await Bun.file(join(copy.folder, "index.html")).text()).toContain(
        "committed together with the narration metadata",
      );
      const copiedJob = `/projects/${copy.projectId}/narration/jobs/${job.id}/audio`;
      expect((await api.request(copiedJob)).status).toBe(200);
    });
  } finally {
    transport.mockRestore();
  }
});

test("an active or pending job keeps its narration history until it is no longer referenced", async () => {
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(async () => speechResponse(), { preconnect: fetch.preconnect }),
  );
  try {
    await withNarrationFixture(async ({ folder, path }) => {
      const currentJobs = async () => (await (await api.request(path)).json()).jobs;
      const remove = (id: string) => api.request(`${path}/${id}`, { method: "DELETE" });
      const first = await (await post(path, {})).json();
      await waitForJob(path, first.id, "completed");
      expect((await remove(first.id)).status).toBe(422);
      expect((await currentJobs()).find(({ id }: { id: string }) => id === first.id)).toMatchObject(
        { deletionBlocked: expect.any(String) },
      );

      await Bun.write(join(folder, "narration.md"), "Второй текст диктора.");
      const next = await (await post(path, {})).json();
      await waitForJob(path, next.id, "completed");
      expect(
        (await currentJobs()).find(({ id }: { id: string }) => id === first.id),
      ).not.toHaveProperty("deletionBlocked");
      expect((await remove(first.id)).status).toBe(200);

      const fragments = path.replace(/jobs$/, "fragments");
      const {
        fragments: [part],
      } = await (await api.request(fragments)).json();
      const spare = await (await post(`${fragments}/${part.id}/takes`, { mode: "new" })).json();
      await waitForJob(path, spare.id, "completed");
      expect((await remove(spare.id)).status).toBe(200);

      const markup = join(folder, "index.html");
      await Bun.write(
        markup,
        (await Bun.file(markup).text()).replace(
          "</main>",
          '<section class="clip" data-start="0.5" data-duration="0.5" data-track-index="1" data-bestgen-cue="диктора"></section></main>',
        ),
      );
      const pending = await (await post(path, { force: true })).json();
      await waitForJob(path, pending.id, "failed");
      expect((await remove(pending.id)).status).toBe(422);
      expect(
        (await currentJobs()).find(({ id }: { id: string }) => id === pending.id),
      ).toMatchObject({ deletionBlocked: expect.any(String) });
      expect(
        (await (await api.request(path.replace(/jobs$/, "pending"))).json()).pending.jobId,
      ).toBe(pending.id);
    });
  } finally {
    transport.mockRestore();
  }
}, 30_000); // Four sequential jobs, including publication and deletion on disk.
