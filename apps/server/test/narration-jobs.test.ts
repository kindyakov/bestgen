import { expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../src/api";
import { createNarration, createVoiceClips } from "../src/features/narration/narration.service";
import { wrapNarrationPcm } from "../src/features/narration/narration-wave";
import userFiles from "../src/infrastructure/user-files.json";

const wav = wrapNarrationPcm(new Uint8Array(48_000)).bytes;
const composition =
  '<!doctype html><html><body><main id="root" data-composition-id="main" data-start="0" data-duration="1" data-width="320" data-height="180"></main></body></html>';

function speechResponse() {
  return Response.json({
    status: "completed",
    steps: [
      {
        type: "model_output",
        content: [
          { type: "audio", mime_type: "audio/wav", data: Buffer.from(wav).toString("base64") },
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
  let status: string | undefined;
  for (let attempt = 0; attempt < 100; attempt++) {
    const { jobs } = await (await api.request(path)).json();
    status = jobs.find((job: { id: string }) => job.id === id)?.status;
    if (status === expected) break;
    await Bun.sleep(20);
  }
  expect(status).toBe(expected);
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
