import { expect, spyOn, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../../src/api";
import { readBriefField } from "../../src/features/video-brief/brief.service";
import { createNarration } from "../../src/features/narration/jobs/lifecycle";
import { beginTurnEdit } from "../../src/features/agent-turns/edits/turn-edit";
import { agentNarration } from "../../src/features/agent-turns/narration/commands";
import { createVoiceDialogue } from "../../src/features/narration/takes/voices";
import {
  composition,
  speechResponse,
  wordsResponse,
  post,
  waitForJob,
  withNarrationFixture,
} from "./fixture";

// WorkerDeck resolves its state directory when the server module loads.
function isolatedStudioTest(name: string, scenario: () => Promise<void>) {
  test(
    name,
    async () => {
      if (
        process.env.BESTGEN_NARRATION_PUBLICATION_TEST_STATE === process.env.BESTGEN_STATE_DIR &&
        process.env.BESTGEN_NARRATION_PUBLICATION_TEST_STATE
      ) {
        await scenario();
        return;
      }
      const state = await mkdtemp(join(tmpdir(), "bestgen-narration-publication-"));
      try {
        const child = Bun.spawn(
          [process.execPath, "--no-env-file", "test", import.meta.path, "-t", name],
          {
            env: {
              ...process.env,
              BESTGEN_STATE_DIR: state,
              BESTGEN_NARRATION_PUBLICATION_TEST_STATE: state,
            },
            stdout: "pipe",
            stderr: "pipe",
          },
        );
        const [code, stdout, stderr] = await Promise.all([
          child.exited,
          new Response(child.stdout).text(),
          new Response(child.stderr).text(),
        ]);
        if (code !== 0) throw new Error(stdout + stderr);
      } finally {
        await rm(state, { recursive: true, force: true });
      }
    },
    { timeout: 20_000 },
  );
}

isolatedStudioTest(
  "publishes an independent cue version on the same WAV after an interrupted draft",
  async () => {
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
  },
);

isolatedStudioTest(
  "resumes agent sync after losing its workspace and undoes the entire recovered edit",
  async () => {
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
  },
);

isolatedStudioTest(
  "rejects a recovered draft whose staged composition fails validation",
  async () => {
    const transport = spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(speechResponse())
      .mockResolvedValueOnce(wordsResponse(["Первый", "текст", "диктора"]));
    try {
      await withNarrationFixture(async ({ folder, workspace, path }) => {
        const initial = await post(path, {});
        await waitForJob(path, (await initial.json()).id, "completed");
        const published = await (await post("/projects/open", { folder })).json();
        const originalSource = await Bun.file(join(folder, "index.html")).text();
        const turn = { engine: "codex" as const, id: randomUUID() };
        const edit = await beginTurnEdit(folder, workspace, true);
        await edit.prepareWorkspace();
        await Bun.write(join(workspace, "effect.js"), "window.effect = true;");
        await Bun.write(
          join(workspace, "index.html"),
          originalSource.replace(
            "</main>",
            '<section class="clip" data-start="0.5" data-duration="0.5" data-bestgen-cue="диктора"></section></main>' +
              '<script src="effect.js" integrity="sha256-first"></script>' +
              '<script src="effect.js" integrity="sha256-second"></script>',
          ),
        );
        const agent = agentNarration(workspace, folder, { ...edit.narrationDraft, turn });
        await expect(
          agent.execute({ operation: "sync" }, new AbortController().signal),
        ).rejects.toThrow("Для синхронизации нужны метки слов.");
        await rm(workspace, { recursive: true, force: true });
        const pending = join(folder, ".bestgen-narration-pending.json");
        const originalPending = await Bun.file(pending).text();

        const narration = path.replace(/\/jobs$/, "");
        const retry = await post(narration + "/retry-timing", {});
        expect(retry.status).toBe(422);
        expect(await retry.json()).toMatchObject({
          message: expect.stringContaining("Conflicting script integrity requirements"),
        });
        expect(await Bun.file(join(folder, "index.html")).text()).toBe(originalSource);
        expect(await Bun.file(join(folder, "effect.js")).exists()).toBeFalse();
        expect(await (await api.request(narration + "/pending")).json()).toMatchObject({
          pending: { duration: 1 },
        });
        expect(await Bun.file(pending).text()).toBe(originalPending);
        const originalPreview = await api.request(
          published.previewUrl.replace("/api/bestgen", "") + "?source=1",
        );
        expect(await originalPreview.text()).toBe(originalSource);
        expect(transport).toHaveBeenCalledTimes(2);
      });
    } finally {
      transport.mockRestore();
    }
  },
);

isolatedStudioTest(
  "rejects malformed agent narration state with the rest of the draft",
  async () => {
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
  },
);

isolatedStudioTest(
  "rolls back interrupted project writes before exposing the composition and undo",
  async () => {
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
      expect(
        (await (await api.request("/projects/" + projectId + "/chat/codex")).json()).undo,
      ).toBe(previous);
    });
  },
);

isolatedStudioTest(
  "opening a project waits for another process to finish its file transaction",
  async () => {
    await withNarrationFixture(async ({ folder, workspace }) => {
      const draft = composition.replace("</main>", "Новая сцена</main>");
      const dictionary = ".bestgen-pronunciation.json";
      const rules = JSON.stringify([{ word: "QA", pronunciation: "кью эй" }]);
      const changes = [
        { path: dictionary, before: null, after: Buffer.from(rules).toString("base64") },
        {
          path: "index.html",
          before: Buffer.from(composition).toString("base64"),
          after: Buffer.from(draft).toString("base64"),
        },
      ];
      const ready = join(workspace, "transaction-started");
      const release = join(workspace, "finish-transaction");
      const source = `
import { Database } from "bun:sqlite";
import { rm } from "node:fs/promises";
import { join } from "node:path";
const [folder, ready, release, draft, dictionary, rules, changes] = Bun.argv.slice(1);
const lock = new Database(join(folder, ".bestgen-file-transaction.lock"));
lock.run("BEGIN IMMEDIATE");
try {
  const journal = join(folder, ".bestgen-file-transaction.json");
  await Bun.write(journal, changes);
  await Bun.write(join(folder, dictionary), rules);
  await Bun.write(ready, "1");
  while (!(await Bun.file(release).exists())) await Bun.sleep(5);
  await Bun.write(join(folder, "index.html"), draft);
  await rm(journal);
} finally {
  lock.close();
}
`;
      const writer = Bun.spawn(
        [
          process.execPath,
          "--no-env-file",
          "-e",
          source,
          folder,
          ready,
          release,
          draft,
          dictionary,
          rules,
          JSON.stringify(changes),
        ],
        { stdout: "ignore", stderr: "pipe", timeout: 10_000 },
      );
      const done = Promise.all([writer.exited, new Response(writer.stderr).text()]);
      try {
        for (let attempt = 0; attempt < 400 && !(await Bun.file(ready).exists()); attempt++)
          await Bun.sleep(5);
        expect(await Bun.file(ready).exists()).toBe(true);
        let opened = false;
        const reading = Promise.resolve(post("/projects/open", { folder })).then((response) => {
          opened = true;
          return response;
        });
        await Bun.sleep(150);
        expect(opened).toBe(false);
        expect(await Bun.file(join(folder, dictionary)).text()).toBe(rules);
        await Bun.write(release, "1");
        expect((await reading).status).toBe(200);
        expect(await Bun.file(join(folder, "index.html")).text()).toBe(draft);
        expect(await Bun.file(join(folder, dictionary)).text()).toBe(rules);
      } finally {
        await Bun.write(release, "1");
        await done;
      }
      const [code, errors] = await done;
      if (code !== 0) throw new Error(errors || "Fixture writer did not finish.");
    });
  },
);

isolatedStudioTest("rejects a draft that changes a fragment to a missing saved take", async () => {
  const transport = spyOn(globalThis, "fetch").mockResolvedValueOnce(speechResponse());
  try {
    await withNarrationFixture(async ({ folder, workspace, path }) => {
      const initial = await post(path, {});
      await waitForJob(path, (await initial.json()).id, "completed");
      const fragments = path.replace(/jobs$/, "fragments");
      const {
        fragments: [first],
      } = await (await api.request(fragments)).json();
      const edit = await beginTurnEdit(folder, workspace, true);
      await edit.prepareWorkspace();
      await Bun.write(join(workspace, "notes.txt"), "Черновик.");
      const selections = ".bestgen-narration/selections.json";
      await Bun.write(
        join(workspace, selections),
        JSON.stringify({
          [first.id]: { fragmentId: first.id, id: randomUUID() },
        }),
      );
      await expect(
        edit.publish({
          projectId: path.split("/")[2]!,
          turn: { engine: "codex", id: randomUUID() },
          scene: undefined,
          signal: new AbortController().signal,
        }),
      ).rejects.toThrow("Выбранный дубль этого фрагмента недоступен.");
      expect(await Bun.file(join(folder, selections)).exists()).toBe(false);
      expect(await Bun.file(join(folder, "notes.txt")).exists()).toBe(false);
      expect((await api.request(fragments)).status).toBe(200);
    });
  } finally {
    transport.mockRestore();
  }
});

isolatedStudioTest(
  "rejects a dialogue choice for a missing fragment or different authored text",
  async () => {
    const provider = spyOn(globalThis, "fetch").mockResolvedValueOnce(speechResponse());
    try {
      await withNarrationFixture(async ({ folder, workspace, path }) => {
        await Bun.write(
          join(folder, ".bestgen-pronunciation.json"),
          JSON.stringify([{ word: "Home", pronunciation: "House" }]),
        );
        const { take } = await createVoiceDialogue(
          workspace,
          {
            id: "interview",
            speakers: [
              { id: "host", voice: "Puck" },
              { id: "guest", voice: "Kore" },
            ],
            lines: [
              { speaker: "host", text: "Home." },
              { speaker: "guest", text: "Yes." },
            ],
          },
          new AbortController().signal,
          fetch,
          folder,
        );
        await Bun.write(join(folder, "narration.md"), "House.\nYes.");
        const fragments = path.replace(/jobs$/, "fragments");
        const {
          fragments: [first],
        } = await (await api.request(fragments)).json();
        const selections = ".bestgen-narration/selections.json";
        const edit = await beginTurnEdit(folder, workspace, true);
        await edit.prepareWorkspace();
        const publication = {
          projectId: path.split("/")[2]!,
          turn: { engine: "codex" as const, id: randomUUID() },
          scene: undefined,
          signal: new AbortController().signal,
        };
        for (const [id, message] of [
          ["d".repeat(64), "Фрагмент изменился"],
          [first.id, "Дубль содержит другой текст или произношение"],
        ]) {
          await Bun.write(join(workspace, selections), JSON.stringify({ [id]: take }));
          await expect(edit.publish(publication)).rejects.toThrow(message);
        }
        expect(await Bun.file(join(folder, selections)).exists()).toBeFalse();
        await Bun.write(join(workspace, "narration.md"), "Home.\nYes.");
        expect(await edit.publish(publication)).toMatchObject({ changed: true });
        expect(await Bun.file(join(folder, selections)).json()).toEqual({ [first.id]: take });
        const undo = await post(`/projects/${publication.projectId}/chat/codex/undo`, {
          turn: publication.turn.id,
          force: false,
        });
        expect(undo.status).toBe(200);
        expect(await Bun.file(join(folder, "narration.md")).text()).toBe("House.\nYes.");
        expect(await Bun.file(join(folder, selections)).exists()).toBeFalse();
        expect(provider).toHaveBeenCalledTimes(1);
      });
    } finally {
      provider.mockRestore();
    }
  },
);
