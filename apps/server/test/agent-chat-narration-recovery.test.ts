import { expect, test } from "bun:test";
import { join } from "node:path";
import { chatFixture } from "./agent-chat-fixture";

const providerSettings = {
  provider: "gemini",
  model: "gemini-3.8-flash-lite-tts",
  voice: "Orus",
};

test("the chat rejects an invalid narration operation before sending any paid request", async () => {
  let requests = 0;
  const fixture = await chatFixture(() => {
    requests++;
    return new Response("Unexpected paid request.", { status: 422 });
  });
  try {
    await fixture.request("/narration/settings", providerSettings, "PUT");
    await fixture.send("Проверь параметры озвучки.", async ({ voice }) => {
      expect(
        await voice({
          operation: "unknown",
          lines: [{ id: "opening", text: "Реплика диктора." }],
        }),
      ).toEqual({ error: "Запрос озвучки имеет неверный формат." });
    });
    expect((await fixture.waitForIdle()).issue).toBeUndefined();
    expect(requests).toBe(0);
  } finally {
    await fixture.close();
  }
}, 30_000);

test("restarting after an interrupted chat keeps a billed synthesis blocked pending the author's decision", async () => {
  const accepted = Promise.withResolvers<void>();
  const release = Promise.withResolvers<Response>();
  const finished = Promise.withResolvers<void>();
  let requests = 0;
  const fixture = await chatFixture(async () => {
    requests++;
    accepted.resolve();
    return release.promise;
  });
  const command = { lines: [{ id: "opening", text: "Реплика диктора." }] };
  try {
    await fixture.request("/narration/settings", providerSettings, "PUT");
    const composition = await Bun.file(join(fixture.folder, "index.html")).text();
    await fixture.send("Запиши вступительную реплику.", async ({ voice, interrupted }) => {
      try {
        await Promise.all([voice(command).catch(() => undefined), interrupted]);
      } finally {
        finished.resolve();
      }
    });
    await accepted.promise;
    await fixture.interrupt();
    await finished.promise;
    await fixture.waitForIdle();
    await fixture.restart();

    await fixture.send("Продолжи запись вступительной реплики.", async ({ voice }) => {
      const state = await voice({ operation: "jobs" });
      expect(state).toMatchObject({
        jobs: [{ kind: "clip", status: "uncertain" }],
      });
      expect(await voice(command)).toMatchObject({
        lines: [{ id: "opening", error: expect.stringContaining("неизвестен") }],
      });
    });
    expect((await fixture.waitForIdle()).issue).toBeUndefined();
    expect(requests).toBe(1);
    expect(await Bun.file(join(fixture.folder, "index.html")).text()).toBe(composition);
  } finally {
    release.resolve(Response.error());
    await fixture.close();
  }
}, 30_000);
