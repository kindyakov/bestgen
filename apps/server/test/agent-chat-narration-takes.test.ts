import { expect, test } from "bun:test";
import { join } from "node:path";
import { chatFixture } from "./agent-chat-fixture";

type Fragment = {
  id: string;
  activeTake?: string;
  takes: { id: string }[];
};

test("a paid take survives both stopping the chat draft and undoing the published edit", async () => {
  let syntheses = 0;
  const fixture = await chatFixture(async (request) => {
    expect(new URL(request.url).pathname).toEndWith("/v1beta/interactions");
    const body = await request.json();
    expect(body.model).toBe("gemini-3.8-flash-lite-tts");
    const pcm = Buffer.alloc(++syntheses * 24_000, 30);
    return Response.json({
      status: "completed",
      steps: [
        {
          type: "model_output",
          content: [
            { type: "audio", mime_type: "audio/l16;rate=24000", data: pcm.toString("base64") },
          ],
        },
      ],
    });
  });
  const saved = Promise.withResolvers<string>();
  const composition = join(fixture.folder, "index.html");
  const fragments = async () =>
    (
      (await fixture.request(`/projects/${fixture.projectId}/narration/fragments`)) as {
        fragments: Fragment[];
      }
    ).fragments;
  try {
    await fixture.request(
      "/narration/settings",
      { provider: "gemini", model: "gemini-3.8-flash-lite-tts", voice: "Orus" },
      "PUT",
    );
    await Bun.write(join(fixture.folder, "narration.md"), "Первый текст диктора.");
    const fragment = (await fragments())[0]!.id;
    await fixture.send("Запиши и собери дорожку.", async ({ voice }) => {
      expect(await voice({ operation: "take", fragment, mode: "reuse" })).toMatchObject({
        take: expect.any(String),
      });
      expect(await voice({ operation: "assemble" })).toMatchObject({ file: expect.any(String) });
    });
    expect((await fixture.waitForIdle()).issue).toBeUndefined();
    const originalHtml = await Bun.file(composition).text();
    const originalTake = (await fragments())[0]!.activeTake;
    expect(originalTake).toBeString();
    const jobsPath = `/projects/${fixture.projectId}/narration/jobs`;
    const listJobs = async () =>
      (await fixture.request(jobsPath)).jobs as { id: string; deletionBlocked?: string }[];
    const originalJob = (await listJobs()).find((job) =>
      job.deletionBlocked?.includes("текущей композиции"),
    );
    expect(originalJob).toBeDefined();

    await fixture.send("Запиши другой дубль и обнови монтаж.", async ({ voice, interrupted }) => {
      const { take } = await voice<{ take: string }>({ operation: "take", fragment, mode: "new" });
      expect(take).toBeString();
      expect(take).not.toBe(originalTake);
      expect(await voice({ operation: "select", fragment, take })).toHaveProperty("fragments");
      expect(await voice({ operation: "assemble" })).toMatchObject({ file: expect.any(String) });
      saved.resolve(take);
      await interrupted;
    });
    const stopping = fixture.waitForIdle();
    const take = await Promise.race([
      saved.promise,
      stopping.then(() => {
        throw new Error("The chat finished before staging the take.");
      }),
    ]);
    await fixture.interrupt();
    await stopping;
    await fixture.restart();

    async function expectOriginal() {
      expect(await Bun.file(composition).text()).toBe(originalHtml);
      expect((await fragments())[0]).toMatchObject({
        activeTake: originalTake,
        takes: expect.arrayContaining([expect.objectContaining({ id: take })]),
      });
    }

    await expectOriginal();
    await fixture.send("Используй уже записанный новый дубль.", async ({ voice }) => {
      expect(await voice({ operation: "select", fragment, take })).toHaveProperty("fragments");
      expect(await voice({ operation: "assemble" })).toMatchObject({ file: expect.any(String) });
    });
    const applied = await fixture.waitForIdle();
    expect(applied.issue).toBeUndefined();
    expect((await fragments())[0]?.activeTake).toBe(take);
    expect(await Bun.file(composition).text()).not.toBe(originalHtml);
    expect(applied.undo).toBeString();
    expect((await listJobs()).find(({ id }) => id === originalJob!.id)?.deletionBlocked).toContain(
      "отмены правки агента",
    );
    await expect(fixture.request(`${jobsPath}/${originalJob!.id}`, {}, "DELETE")).rejects.toThrow(
      "отмены правки агента",
    );
    await fixture.undo(applied.undo!);
    await fixture.restart();

    await expectOriginal();
    await fixture.send("Проверь, что сохранены оба дубля.", async ({ voice }) => {
      expect(await voice({ operation: "fragments" })).toMatchObject({
        fragments: [
          {
            activeTake: originalTake,
            takes: expect.arrayContaining([
              expect.objectContaining({ id: originalTake }),
              expect.objectContaining({ id: take }),
            ]),
          },
        ],
      });
    });
    expect((await fixture.waitForIdle()).issue).toBeUndefined();
    expect(syntheses).toBe(2);
  } finally {
    await fixture.close();
  }
}, 40_000);
