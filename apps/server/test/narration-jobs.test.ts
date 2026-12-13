import { expect, spyOn, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../src/api";
import { readBriefField } from "../src/features/video-brief/brief.service";
import { createNarration } from "../src/features/narration/jobs/lifecycle";
import { beginTurnEdit } from "../src/features/agent-turns/turn-edit";
import { agentNarration } from "../src/features/agent-turns/narration/commands";
import { createVoiceClips } from "../src/features/narration/takes/voices";
import { wrapNarrationPcm } from "../src/features/narration/audio/wave";
import userFiles from "../src/infrastructure/user-files.json";

const wav = wrapNarrationPcm(new Uint8Array(48_000)).bytes;
const composition =
  '<!doctype html><html><body><main id="root" data-composition-id="main" data-start="0" data-duration="1" data-width="320" data-height="180"></main></body></html>';

function speechResponse(audio = wav) {
  return Response.json({
    status: "completed",
    steps: [
      {
        type: "model_output",
        content: [
          { type: "audio", mime_type: "audio/wav", data: Buffer.from(audio).toString("base64") },
        ],
      },
    ],
  });
}

function wordsResponse(words: string[]) {
  return Response.json({
    status: "completed",
    steps: [
      {
        type: "model_output",
        content: [
          {
            type: "text",
            text: words.join(" "),
            annotations: words.map((text, index) => ({
              type: "word_info",
              text,
              start_offset: `${index / 10}s`,
              end_offset: `${(index + 1) / 10}s`,
            })),
          },
        ],
      },
    ],
  });
}

function post(path: string, input: object) {
  return api.request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

async function waitForJob(path: string, id: string, expected: string) {
  let state: { status: string; message?: string } | undefined;
  for (let attempt = 0; attempt < 100; attempt++) {
    const { jobs } = await (await api.request(path)).json();
    state = jobs.find((job: { id: string }) => job.id === id);
    if (state?.status === expected) break;
    await Bun.sleep(20);
  }
  expect(state).toMatchObject({ status: expected });
}

async function withNarrationFixture(
  run: (input: { folder: string; workspace: string; path: string }) => Promise<void>,
) {
  const directory = await mkdtemp(join(tmpdir(), "bestgen-narration-jobs-"));
  const folder = join(directory, "project");
  const workspace = join(directory, "agent");
  const previousState = process.env.BESTGEN_STATE_DIR;
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.BESTGEN_STATE_DIR = join(directory, "state");
  process.env.GEMINI_API_KEY = "fixture-narration-key";
  const keyring = spyOn(Bun.secrets, "get").mockResolvedValue(null);
  try {
    await Bun.write(
      join(process.env.BESTGEN_STATE_DIR, userFiles.settings),
      JSON.stringify({
        provider: "gemini",
        providers: { gemini: { model: "gemini-3.8-flash-tts", voice: "Kore" } },
      }),
    );
    await Bun.write(join(folder, "narration.md"), "Первый текст диктора.");
    await Bun.write(join(folder, "index.html"), composition);
    await Bun.write(join(workspace, "index.html"), composition);
    const open = await post("/projects/open", { folder });
    expect(open.status).toBe(200);
    const { projectId } = await open.json();
    await run({ folder, workspace, path: `/projects/${projectId}/narration/jobs` });
  } finally {
    keyring.mockRestore();
    if (previousState === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = previousState;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    await rm(directory, { recursive: true, force: true });
  }
}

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

test("plans and synthesizes within a model limit from the provider catalogue", async () => {
  const calls: string[] = [];
  const previousKey = process.env.POLZA_API_KEY;
  process.env.POLZA_API_KEY = "fixture-narration-limit";
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const request = new Request(input, init);
        expect(request.headers.get("authorization")).toBe("Bearer fixture-narration-limit");
        if (request.url === "https://polza.ai/api/v1/models?type=tts")
          return Response.json({
            data: [{ id: "fixture/short", type: "tts", parameters: { max_input_chars: 50 } }],
          });
        expect(request.url).toBe("https://polza.ai/api/v1/audio/speech");
        const { input: text } = await request.json();
        calls.push(text);
        if (text.length > 50) return new Response(null, { status: 422 });
        return new Response(wav, { headers: { "content-type": "audio/wav" } });
      },
      { preconnect: fetch.preconnect },
    ),
  );
  try {
    await withNarrationFixture(async ({ folder, path }) => {
      const selection = { provider: "polza", model: "fixture/short", voice: "fixture-voice" };
      await Bun.write(
        join(process.env.BESTGEN_STATE_DIR!, userFiles.settings),
        JSON.stringify({
          provider: "polza",
          providers: { polza: selection },
        }),
      );
      await Bun.write(join(folder, "narration.md"), "А".repeat(44) + " " + "Б".repeat(45));
      expect((await post("/narration/settings/catalog", { provider: "polza" })).status).toBe(200);
      const plan = await (await post(path + "/plan", {})).json();
      expect(plan).toMatchObject({ characters: 90, totalFragments: 2, newFragments: 2 });
      expect(calls).toEqual([]);
      const { id } = await (await post(path, { fingerprint: plan.fingerprint })).json();
      await waitForJob(path, id, "completed");
      expect(calls.toSorted()).toEqual(["А".repeat(44), "Б".repeat(45)]);
    });
  } finally {
    transport.mockRestore();
    if (previousKey === undefined) delete process.env.POLZA_API_KEY;
    else process.env.POLZA_API_KEY = previousKey;
  }
});

test("publishes an independent cue version on the same WAV after an interrupted draft", async () => {
  const calls: string[] = [];
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const { model } = await new Request(input, init).json();
        calls.push(model);
        return model === "gemini-transcribe-1"
          ? wordsResponse(["Первый", "текст", "диктора"])
          : speechResponse();
      },
      { preconnect: fetch.preconnect },
    ),
  );
  const cuePath = (source: string) => source.match(/data-bestgen-timing="([^"]+)"/)![1]!;
  const wavPath = (source: string) => source.match(/id="bestgen-narration" src="([^"]+)"/)![1]!;
  const withCue = (phrase: string) =>
    composition.replace(
      "</main>",
      `<section class="clip" id="caption" data-start="0.5" data-duration="0.5" data-track-index="0" data-bestgen-cue="${phrase}"></section></main>`,
    );
  try {
    await withNarrationFixture(async ({ folder, workspace, path }) => {
      await Bun.write(join(folder, "index.html"), withCue("текст"));
      const initial = await post(path, { allowTimingRecognition: true });
      await waitForJob(path, (await initial.json()).id, "completed");
      const originalSource = await Bun.file(join(folder, "index.html")).text();
      const oldCues = await Bun.file(join(folder, cuePath(originalSource))).json();
      expect(oldCues.cues).toEqual([{ phrase: "текст", start: 0.1 }]);

      const originalText = await readBriefField(folder, "narration");
      await Bun.write(join(workspace, "narration.md"), originalText.text);
      await Bun.write(
        join(workspace, "index.html"),
        originalSource.replace('data-bestgen-cue="текст"', 'data-bestgen-cue="диктора"'),
      );
      const turn = randomUUID();
      await createNarration(workspace, undefined, undefined, {
        variantFolder: folder,
        turn: { engine: "codex", id: turn },
        originalSource,
        originalTextVersion: originalText.version,
        changes: [],
      });
      // The agent stopped after it prepared the files in its workspace.
      const prepared = await Bun.file(join(workspace, "index.html")).text();
      expect(wavPath(prepared)).toBe(wavPath(originalSource));
      const nextCuePath = cuePath(prepared);
      expect(nextCuePath).not.toBe(cuePath(originalSource));
      expect((await Bun.file(join(workspace, nextCuePath)).json()).cues).toEqual([
        { phrase: "диктора", start: 0.2 },
      ]);
      const { projectId } = await (await post("/projects/open", { folder })).json();
      expect(await Bun.file(join(folder, "index.html")).text()).toBe(originalSource);
      expect(await Bun.file(join(folder, cuePath(originalSource))).json()).toEqual(oldCues);
      expect(calls).toEqual(["gemini-3.8-flash-tts", "gemini-transcribe-1"]);

      const retried = await post(`/projects/${projectId}/narration/retry-timing`, {});
      expect(retried.status).toBe(200);
      const published = await Bun.file(join(folder, "index.html")).text();
      expect(wavPath(published)).toBe(wavPath(originalSource));
      expect(cuePath(published)).toBe(nextCuePath);
      expect((await Bun.file(join(folder, nextCuePath)).json()).cues).toEqual([
        { phrase: "диктора", start: 0.2 },
      ]);
      expect(await Bun.file(join(folder, cuePath(originalSource))).json()).toEqual(oldCues);
      expect(calls).toEqual(["gemini-3.8-flash-tts", "gemini-transcribe-1"]);
      const chat = "/projects/" + projectId + "/chat/codex";
      expect((await (await api.request(chat)).json()).undo).toBe(turn);
      expect((await post(chat + "/undo", { turn, force: false })).status).toBe(200);
      expect(await Bun.file(join(folder, "index.html")).text()).toBe(originalSource);
      expect(await Bun.file(join(folder, cuePath(originalSource))).json()).toEqual(oldCues);
      expect(await Bun.file(join(folder, wavPath(published))).exists()).toBe(true);
    });
  } finally {
    transport.mockRestore();
  }
});

test("resumes agent sync after losing its workspace and undoes the entire recovered edit", async () => {
  const calls: string[] = [];
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const { model } = await new Request(input, init).json();
        calls.push(model);
        return model === "gemini-transcribe-1"
          ? wordsResponse(["Первый", "текст", "диктора"])
          : speechResponse();
      },
      { preconnect: fetch.preconnect },
    ),
  );
  try {
    await withNarrationFixture(async ({ folder, workspace, path }) => {
      const initial = await post(path, {});
      await waitForJob(path, (await initial.json()).id, "completed");
      const originalSource = await Bun.file(join(folder, "index.html")).text();
      const turn = { engine: "codex" as const, id: randomUUID() };
      const edit = await beginTurnEdit(folder, workspace, true);
      await edit.prepareWorkspace();
      await Bun.write(
        join(workspace, "index.html"),
        originalSource.replace(
          "</main>",
          '<section class="clip" id="caption" data-start="0.5" data-duration="0.5" data-track-index="0" data-bestgen-cue="диктора"></section></main>',
        ),
      );
      const dictionary = ".bestgen-pronunciation.json";
      const design = "notes.txt";
      const rules = [{ word: "NGINX", pronunciation: "энжинкс" }];
      await Bun.write(join(workspace, dictionary), JSON.stringify(rules));
      await Bun.write(join(workspace, design), "Оформление из чата.");
      const agent = agentNarration(workspace, folder, { ...edit.narrationDraft, turn });
      await expect(
        agent.execute({ operation: "sync" }, new AbortController().signal),
      ).rejects.toThrow("Для синхронизации нужны метки слов.");
      await rm(workspace, { recursive: true, force: true });
      const { projectId } = await (await post("/projects/open", { folder })).json();
      const narration = "/projects/" + projectId + "/narration";
      expect(await Bun.file(join(folder, "index.html")).text()).toBe(originalSource);
      expect(await (await api.request(narration + "/pending")).json()).toMatchObject({
        pending: { duration: 1 },
      });
      await Bun.write(join(folder, dictionary), "[]");
      expect((await post(narration + "/retry-timing", {})).status).toBe(422);
      expect(calls).toEqual(["gemini-3.8-flash-tts"]);
      await rm(join(folder, dictionary));
      expect((await post(narration + "/retry-timing", {})).status).toBe(200);
      expect(await Bun.file(join(folder, dictionary)).json()).toEqual(rules);
      expect(await Bun.file(join(folder, design)).text()).toBe("Оформление из чата.");

      const chat = "/projects/" + projectId + "/chat/codex";
      expect((await (await api.request(chat)).json()).undo).toBe(turn.id);
      await Bun.write(join(folder, design), "Последующая ручная правка.");
      const conflict = await post(chat + "/undo", { turn: turn.id, force: false });
      expect(await conflict.json()).toEqual({ conflicts: [design] });
      expect((await post(chat + "/undo", { turn: turn.id, force: true })).status).toBe(200);
      expect(await Bun.file(join(folder, "index.html")).text()).toBe(originalSource);
      expect(await Bun.file(join(folder, dictionary)).exists()).toBe(false);
      expect(await Bun.file(join(folder, design)).exists()).toBe(false);
      expect(calls).toEqual(["gemini-3.8-flash-tts", "gemini-transcribe-1"]);
    });
  } finally {
    transport.mockRestore();
  }
});

test("rejects malformed agent narration state with the rest of the draft", async () => {
  await withNarrationFixture(async ({ folder, workspace, path }) => {
    const projectId = path.split("/")[2]!;
    const edit = await beginTurnEdit(folder, workspace, true);
    await edit.prepareWorkspace();
    await Bun.write(join(workspace, "notes.txt"), "Черновик.");
    const settings = ".bestgen-narration-settings.json";
    await Bun.write(join(workspace, settings), '{"mode":"custom"}');
    await expect(
      edit.publish({
        projectId,
        turn: { engine: "codex", id: randomUUID() },
        scene: undefined,
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow();
    expect(await Bun.file(join(folder, settings)).exists()).toBe(false);
    expect(await Bun.file(join(folder, "notes.txt")).exists()).toBe(false);
    const response = await api.request("/projects/" + projectId + "/narration/settings");
    expect(response.status).toBe(200);
  });
});

test("rolls back interrupted project writes before exposing the composition and undo", async () => {
  await withNarrationFixture(async ({ folder, path }) => {
    const projectId = path.split("/")[2]!;
    const previous = randomUUID();
    const unfinished = randomUUID();
    const dictionary = ".bestgen-pronunciation.json";
    const receipt = ".bestgen-agent-undo-codex.jsonl";
    const edit = (path: string, before: string | null, after: string) => ({
      path,
      before: before === null ? null : Buffer.from(before).toString("base64"),
      after: Buffer.from(after).toString("base64"),
    });
    const firstReceipt = JSON.stringify(previous) + "\n[]";
    const secondReceipt = JSON.stringify(unfinished) + "\n[]";
    const rules = JSON.stringify([{ word: "WA", pronunciation: "ва" }]);
    // Match the disk left by a process that wrote metadata and stopped before index.html.
    await Bun.write(join(folder, dictionary), rules);
    await Bun.write(join(folder, receipt), secondReceipt);
    await Bun.write(
      join(folder, ".bestgen-file-transaction.json"),
      JSON.stringify([
        edit(dictionary, null, rules),
        edit(receipt, firstReceipt, secondReceipt),
        edit("index.html", composition, composition.replace("</main>", "Черновик</main>")),
      ]),
    );

    const opened = await Promise.all([
      post("/projects/open", { folder }),
      post("/projects/open", { folder }),
    ]);
    expect(opened.map(({ status }) => status)).toEqual([200, 200]);
    expect(await Bun.file(join(folder, dictionary)).exists()).toBe(false);
    expect(await Bun.file(join(folder, "index.html")).text()).toBe(composition);
    expect((await (await api.request("/projects/" + projectId + "/chat/codex")).json()).undo).toBe(
      previous,
    );
  });
});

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
});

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

test("keeps a paid draft take after cancellation and loss of the agent workspace", async () => {
  const beganTiming = Promise.withResolvers<void>();
  const timing = Promise.withResolvers<Response>();
  const transport = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(speechResponse())
    .mockResolvedValueOnce(speechResponse())
    .mockImplementationOnce(
      Object.assign(
        () => {
          beganTiming.resolve();
          return timing.promise;
        },
        { preconnect: fetch.preconnect },
      ),
    );
  try {
    await withNarrationFixture(async ({ folder, workspace, path }) => {
      const start = await post(path, {});
      await waitForJob(path, (await start.json()).id, "completed");
      const originalSource = await Bun.file(join(folder, "index.html")).text();
      const original = await Bun.file(join(folder, "narration.md")).text();
      const edited = "Агент подготовил исправленный текст диктора.";
      await Bun.write(join(workspace, "narration.md"), edited);
      await Bun.write(
        join(workspace, "index.html"),
        composition.replace(
          "</main>",
          `<section class="clip" data-start="0" data-duration="1" data-bestgen-cue="${edited}"></section></main>`,
        ),
      );
      const cancel = new AbortController();
      const draft = createNarration(workspace, undefined, cancel.signal, {
        variantFolder: folder,
        originalSource,
        originalTextVersion: createHash("sha256").update(original).digest("hex"),
        changes: [],
      });
      await Promise.race([beganTiming.promise, draft]);
      cancel.abort();
      timing.resolve(Response.error());
      await expect(draft).rejects.toThrow();
      await rm(workspace, { recursive: true, force: true });

      expect(await Bun.file(join(folder, "index.html")).text()).toBe(originalSource);
      expect(await Bun.file(join(folder, "narration.md")).text()).toBe(original);
      await Bun.write(join(folder, "narration.md"), edited);
      const reopen = await post("/projects/open", { folder });
      const fragmentsPath = `/projects/${(await reopen.json()).projectId}/narration/fragments`;
      const {
        fragments: [saved],
      } = await (await api.request(fragmentsPath)).json();
      expect(saved).toMatchObject({ text: edited, status: "ready" });
      expect(saved.takes).toContainEqual(
        expect.objectContaining({ id: saved.activeTake, compatible: true }),
      );
      const assembly = await post(`${fragmentsPath}/assemble`, {});
      await waitForJob(path, (await assembly.json()).id, "completed");
      expect(transport).toHaveBeenCalledTimes(3);
    });
  } finally {
    timing.resolve(Response.error());
    transport.mockRestore();
  }
});

test("shares the editor and chat assembly lock and preserves results after the text changes", async () => {
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<Response>();
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      () => {
        started.resolve();
        return response.promise;
      },
      { preconnect: fetch.preconnect },
    ),
  );
  try {
    await withNarrationFixture(async ({ folder, workspace, path }) => {
      const plan = await post(`${path}/plan`, {});
      expect(plan.status).toBe(200);
      expect(await plan.json()).toMatchObject({
        totalFragments: 1,
        readyFragments: 0,
        newFragments: 1,
      });
      const start = await post(path, {});
      expect(start.status).toBe(200);
      const { id } = await start.json();
      await started.promise;
      const duplicate = await post(path, {});
      expect(duplicate.status).toBe(200);
      expect(await duplicate.json()).toMatchObject({ id });
      await expect(
        createNarration(workspace, undefined, undefined, {
          variantFolder: folder,
          originalSource: composition,
          originalTextVersion: "",
          changes: [],
        }),
      ).rejects.toThrow("Озвучка проекта уже создаётся.");
      await Bun.write(join(folder, "narration.md"), "Исправленный текст диктора.");
      response.resolve(speechResponse());
      await waitForJob(path, id, "stale");
      expect(await Bun.file(join(folder, "index.html")).text()).not.toContain("assets/narration/");
      const audio = await api.request(`${path}/${id}/audio`);
      expect(audio.status).toBe(200);
      expect(new Uint8Array(await audio.arrayBuffer())).toEqual(wav);
      const apply = await post(`${path}/${id}/apply`, {});
      expect(apply.status).toBe(200);
      expect(await Bun.file(join(folder, "index.html")).text()).toContain("assets/narration/");
      expect(await Bun.file(join(folder, "narration.md")).text()).toBe(
        "Исправленный текст диктора.",
      );
      const storage = "/narration/settings/storage";
      const before = await (await api.request(storage)).json();
      const clean = await api.request(storage, { method: "DELETE" });
      expect(clean.status).toBe(200);
      expect((await clean.json()).intermediateBytes).toBeLessThan(before.intermediateBytes);
      const retained = await api.request(`${path}/${id}/audio`);
      expect(new Uint8Array(await retained.arrayBuffer())).toEqual(wav);
      expect(transport).toHaveBeenCalledTimes(1);
    });
  } finally {
    response.resolve(Response.error());
    transport.mockRestore();
  }
});

test("asks Studio for a separate decision before retrying an agent clip with unknown billing", async () => {
  const started = Promise.withResolvers<void>();
  const failure = Promise.withResolvers<Response>();
  const transport = spyOn(globalThis, "fetch").mockImplementationOnce(
    Object.assign(
      () => {
        started.resolve();
        return failure.promise;
      },
      { preconnect: fetch.preconnect },
    ),
  );
  try {
    await withNarrationFixture(async ({ folder, workspace, path }) => {
      const line = { id: "voice", text: "Реплика из чата." };
      const signal = new AbortController().signal;
      const generating = createVoiceClips(workspace, [line], signal, undefined, folder);
      await started.promise;
      const editor = await post(path, {});
      expect(editor.status).toBe(200);
      const { id } = await editor.json();
      failure.reject(new TypeError("fixture lost connection after acceptance"));
      expect(await generating).toMatchObject([
        { id: "voice", error: expect.stringContaining("неизвестен") },
      ]);
      await waitForJob(path, id, "uncertain");
      const declined = await post(`${path}/${id}/resume`, {});
      expect(await declined.json()).toMatchObject({ status: "uncertain", kind: "clip" });
      expect(transport).toHaveBeenCalledTimes(1);
      transport.mockResolvedValueOnce(speechResponse());
      const confirmed = await post(`${path}/${id}/resume`, { allowUncertain: true });
      expect(confirmed.status).toBe(200);
      await waitForJob(path, id, "completed");
      expect((await post(`${path}/${id}/apply`, {})).status).toBe(422);
      expect(await createVoiceClips(workspace, [line], signal, undefined, folder)).toMatchObject([
        { id: "voice", file: expect.stringMatching(/^assets\/narration\/.+\.wav$/), duration: 1 },
      ]);
      expect(await Bun.file(join(folder, "index.html")).text()).toBe(composition);
      expect(transport).toHaveBeenCalledTimes(2);
    });
  } finally {
    failure.resolve(Response.error());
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
