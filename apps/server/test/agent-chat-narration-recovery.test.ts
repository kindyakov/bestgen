import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { chatFixture } from "./agent-chat-fixture";

test("the chat ignores mixed-case Bestgen metadata and can undo the remaining edit", async () => {
  const fixture = await chatFixture(() => Response.error());
  try {
    await fixture.send("Add a project note.", async ({ workspace }) => {
      await Bun.write(join(workspace, ".Bestgen-notes.txt"), "Draft note");
      await Bun.write(join(workspace, "notes.txt"), "Project note");
    });
    const completed = await fixture.waitForIdle();
    expect(completed.issue).toBeUndefined();
    expect(await Bun.file(join(fixture.folder, ".Bestgen-notes.txt")).exists()).toBeFalse();
    expect(await Bun.file(join(fixture.folder, "notes.txt")).text()).toBe("Project note");
    await fixture.restart();
    await fixture.undo(completed.undo!);
    expect(await Bun.file(join(fixture.folder, "notes.txt")).exists()).toBeFalse();
  } finally {
    await fixture.close();
  }
}, 30_000);

test("reopening recovers an interrupted edit and an undo receipt written by the previous version", async () => {
  const fixture = await chatFixture();
  try {
    const path = ".Bestgen-notes.txt";
    const note = join(fixture.folder, path);
    const draft = Buffer.from("First draft").toString("base64");
    const interrupted = Buffer.from("Interrupted edit").toString("base64");
    const turn = randomUUID();
    await Bun.write(note, "Interrupted edit");
    await Bun.write(
      join(fixture.folder, ".bestgen-file-transaction.json"),
      JSON.stringify([{ path, before: draft, after: interrupted }]),
    );
    await Bun.write(
      join(fixture.folder, ".bestgen-agent-undo-codex.jsonl"),
      JSON.stringify(turn) + "\n" + JSON.stringify([{ path, before: null, after: draft }]),
    );
    await fixture.restart();
    expect(await Bun.file(note).text()).toBe("First draft");
    await fixture.undo(turn);
    expect(await Bun.file(note).exists()).toBeFalse();
  } finally {
    await fixture.close();
  }
}, 30_000);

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
