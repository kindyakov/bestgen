import { expect, test } from "bun:test";
import { chatFixture } from "./agent-chat-fixture";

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
    await fixture.restart();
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
