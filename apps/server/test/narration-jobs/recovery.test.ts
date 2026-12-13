import { expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { api } from "../../src/api";
import { createNarration } from "../../src/features/narration/jobs/lifecycle";
import { createVoiceClips } from "../../src/features/narration/takes/voices";
import {
  wav,
  composition,
  speechResponse,
  post,
  waitForJob,
  withNarrationFixture,
} from "./fixture";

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
      const scratch = await mkdtemp(join(folder, ".bestgen-narration", "jobs", id, "assembly-"));
      const scratchAudio = join(scratch, "assembly.wav");
      const scratchBytes = await Bun.write(scratchAudio, new Uint8Array(64_000));
      const storage = "/narration/settings/storage";
      expect((await api.request(storage, { method: "DELETE" })).status).toBe(200);
      expect(await Bun.file(scratchAudio).exists()).toBeTrue();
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
      const before = await (await api.request(storage)).json();
      const clean = await api.request(storage, { method: "DELETE" });
      expect(clean.status).toBe(200);
      expect((await clean.json()).intermediateBytes).toBeLessThanOrEqual(
        before.intermediateBytes - scratchBytes,
      );
      expect(await Bun.file(scratchAudio).exists()).toBeFalse();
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

test("deleting a variant waits for its paid narration job to release the variant", async () => {
  const requested = Promise.withResolvers<void>();
  const response = Promise.withResolvers<Response>();
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      () => {
        requested.resolve();
        return response.promise;
      },
      { preconnect: fetch.preconnect },
    ),
  );
  try {
    await withNarrationFixture(async ({ path }) => {
      const projectPath = path.replace(/\/narration\/jobs$/, "");
      const created = await post(`${projectPath}/variants`, { mode: "duplicate", name: "Voice" });
      expect(created.status).toBe(200);
      const { projectId, folder } = await created.json();
      const jobsPath = `/projects/${projectId}/narration/jobs`;
      const start = await post(jobsPath, {});
      expect(start.status).toBe(200);
      const { id } = await start.json();
      await requested.promise;

      const remove = () => api.request(`/projects/${projectId}/variant`, { method: "DELETE" });
      const busy = await remove();
      const stillExists = await Bun.file(join(folder, "index.html")).exists();
      response.resolve(speechResponse());
      await waitForJob(jobsPath, id, "completed");
      expect(busy.status).toBe(409);
      expect(await busy.json()).toMatchObject({ message: expect.stringContaining("озвучки") });
      expect(stillExists).toBeTrue();
      expect((await remove()).status).toBe(200);
      expect(await Bun.file(join(folder, "index.html")).exists()).toBeFalse();
    });
  } finally {
    response.resolve(Response.error());
    transport.mockRestore();
  }
});
