import { expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../src/api";
import { wrapNarrationPcm } from "../src/features/narration/narration-wave";
import userFiles from "../src/infrastructure/user-files.json";

test("keeps a completed background recording available after its text changes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "bestgen-narration-jobs-"));
  const folder = join(directory, "project");
  const previousState = process.env.BESTGEN_STATE_DIR;
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.BESTGEN_STATE_DIR = join(directory, "state");
  process.env.GEMINI_API_KEY = "fixture-narration-key";
  const keyring = spyOn(Bun.secrets, "get").mockResolvedValue(null);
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
  const wav = wrapNarrationPcm(new Uint8Array(48_000)).bytes;
  try {
    await Bun.write(
      join(process.env.BESTGEN_STATE_DIR, userFiles.settings),
      JSON.stringify({
        provider: "gemini",
        providers: { gemini: { model: "gemini-3.8-flash-tts", voice: "Kore" } },
      }),
    );
    const post = (path: string, input: object) =>
      api.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
    await Bun.write(join(folder, "narration.md"), "Первый текст диктора.");
    const opened = await post("/projects/open", { folder });
    expect(opened.status).toBe(409);
    await Bun.write(
      join(folder, "index.html"),
      '<main id="root" data-composition-id="main" data-start="0" data-duration="1" data-width="320" data-height="180"></main>',
    );
    const open = await post("/projects/open", { folder });
    expect(open.status).toBe(200);
    const { projectId } = await open.json();
    const path = `/projects/${projectId}/narration/jobs`;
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
    await Bun.write(join(folder, "narration.md"), "Исправленный текст диктора.");
    response.resolve(
      Response.json({
        status: "completed",
        steps: [
          {
            type: "model_output",
            content: [
              { type: "audio", mime_type: "audio/wav", data: Buffer.from(wav).toString("base64") },
            ],
          },
        ],
      }),
    );
    let status: string | undefined;
    for (let attempt = 0; attempt < 100; attempt++) {
      const { jobs } = await (await api.request(path)).json();
      status = jobs.find((job: { id: string }) => job.id === id)?.status;
      if (status === "stale") break;
      await Bun.sleep(20);
    }
    expect(status).toBe("stale");
    expect(await Bun.file(join(folder, "index.html")).text()).not.toContain("assets/narration/");
    const audio = await api.request(`${path}/${id}/audio`);
    expect(audio.status).toBe(200);
    expect(new Uint8Array(await audio.arrayBuffer())).toEqual(wav);
    const apply = await post(`${path}/${id}/apply`, {});
    expect(apply.status).toBe(200);
    expect(await Bun.file(join(folder, "index.html")).text()).toContain("assets/narration/");
    expect(await Bun.file(join(folder, "narration.md")).text()).toBe("Исправленный текст диктора.");
    expect(transport).toHaveBeenCalledTimes(1);
  } finally {
    response.resolve(Response.error());
    transport.mockRestore();
    keyring.mockRestore();
    if (previousState === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = previousState;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    await rm(directory, { recursive: true, force: true });
  }
});
