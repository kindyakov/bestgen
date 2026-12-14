import { expect, test } from "bun:test";
import { chatFixture } from "./agent-chat-fixture";

test("the same send receipt after restart cannot run an agent edit twice", async () => {
  const fixture = await chatFixture();
  try {
    const text = "Проверь монтаж";
    await fixture.send(text, async () => {});
    const completed = await fixture.waitForIdle();
    const messageId = completed.messages[0]!.id;
    await fixture.restart();
    const replay = await fixture.request(`/projects/${fixture.projectId}/chat/codex/send`, {
      text,
      messageId,
    });
    expect(replay.running).toBe(false);
    expect(replay.messages).toEqual(completed.messages);
  } finally {
    await fixture.close();
  }
}, 30000);

test("reopening Studio mid-turn retains the request and reports an unknown outcome without resending", async () => {
  const fixture = await chatFixture();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  try {
    const sent = await fixture.send("Проверь вступление", async () => {
      started.resolve();
      await release.promise;
    });
    await started.promise;
    fixture.setSessionStatus("running");
    await fixture.restart();
    const active = await fixture.chat();
    expect(active.running).toBe(true);
    expect(active.messages).toEqual(sent.messages);
    await expect(
      fixture.request(`/projects/${fixture.projectId}/chat/codex/send`, { text: "Начни заново" }),
    ).rejects.toThrow("выполняется");
    fixture.setSessionStatus("idle");
    const restored = await fixture.chat();
    expect(restored.running).toBe(false);
    expect(restored.issue).toContain("неизвестен");
    expect(sent.messages[0].turn).toBeString();
    expect(restored.messages).toEqual(sent.messages);
    expect((await fixture.chat()).messages).toEqual(restored.messages);
  } finally {
    release.resolve();
    await fixture.close();
  }
}, 30000);
