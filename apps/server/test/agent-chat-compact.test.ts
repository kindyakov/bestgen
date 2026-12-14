import { expect, test } from "bun:test";
import { join } from "node:path";
import { chatFixture } from "./agent-chat-fixture";

test("Codex keeps confirmed compaction when a late interrupt is ignored", async () => {
  const fixture = await chatFixture();
  const messageId = crypto.randomUUID();
  const confirmed = Promise.withResolvers<void>();
  try {
    await fixture.send("Посмотри композицию", async () => {});
    await fixture.waitForIdle();
    await fixture.compact(
      async ({ emit, interrupted }) => {
        emit({ type: "context_compacted", uuid: "compaction-item", parentToolUseId: null });
        confirmed.resolve();
        await interrupted;
      },
      undefined,
      messageId,
    );
    await confirmed.promise;
    await fixture.interrupt();
    const result = await fixture.waitForIdle();
    expect(result.issue).toBeUndefined();
    expect(result.messages.at(-1)).toMatchObject({ id: messageId, text: "Контекст Codex сжат." });
    await fixture.restart();
    expect((await fixture.chat()).messages).toEqual(result.messages);
  } finally {
    await fixture.close();
  }
}, 25_000);

test("Codex keeps the chat locked if it loses confirmation during compaction", async () => {
  const fixture = await chatFixture();
  const finish = Promise.withResolvers<void>();
  const path = `/projects/${fixture.projectId}/chat/codex`;
  try {
    await fixture.send("Посмотри композицию", async () => {});
    const before = await fixture.waitForIdle();
    await fixture.compact(async ({ emit }) => {
      fixture.setSessionStatus("running");
      emit({ type: "session_error", message: "Канал закрыт до завершения операции" });
      await finish.promise;
    });
    const state = await fixture.waitFor(async () => {
      const current = await fixture.chat();
      return current.issue ? current : undefined;
    });
    expect(state.running).toBe(true);
    await expect(fixture.request(`${path}/clear`, {})).rejects.toThrow("активного запроса");
    finish.resolve();
    fixture.setSessionStatus("idle");
    const after = await fixture.waitForIdle();
    expect(after.issue).toContain("Итог сжатия контекста Codex неизвестен");
    expect(after.messages).toEqual(before.messages);
  } finally {
    finish.resolve();
    await fixture.close();
  }
}, 25000);

test("Codex replays the compact receipt during execution and after restart", async () => {
  const fixture = await chatFixture();
  const finish = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  try {
    await fixture.send("Добавь сценарий", async ({ workspace }) => {
      await Bun.write(join(workspace, "scenario.md"), "Сценарий до сжатия.");
    });
    const before = await fixture.waitForIdle();
    expect(before.undo).toBeTruthy();
    const messageId = crypto.randomUUID();
    const retry = () =>
      fixture.request(`/projects/${fixture.projectId}/chat/codex/compact`, { messageId });
    const running = await fixture.compact(
      async ({ conversation, prompt, emit }) => {
        started.resolve();
        expect(conversation).toBe(1);
        expect(prompt).toBe("/compact");
        await finish.promise;
        emit({ type: "context_compacted", uuid: "compaction-item", parentToolUseId: null });
      },
      { totalTokens: 100, maxTokens: 1000 },
      messageId,
    );
    expect(running.running).toBe(true);
    await started.promise;
    expect(await retry()).toMatchObject({ running: true });
    await expect(
      fixture.request(`/projects/${fixture.projectId}/chat/codex/compact`, {}),
    ).rejects.toThrow("Дождитесь завершения");
    finish.resolve();
    const after = await fixture.waitForIdle();
    expect(after.contextUsage).toMatchObject({ totalTokens: 100, maxTokens: 1000 });
    expect(after.undo).toBe(before.undo);
    expect(after.messages).toEqual([
      ...before.messages,
      expect.objectContaining({ id: messageId, text: "Контекст Codex сжат." }),
    ]);
    await fixture.restart();
    expect(await retry()).toMatchObject({ running: false, messages: after.messages });
  } finally {
    finish.resolve();
    await fixture.close();
  }
}, 25_000);

test("Codex only accepts compaction for an existing thread on a supported WorkerDeck gateway", async () => {
  const fixture = await chatFixture();
  const path = `/projects/${fixture.projectId}/chat/codex`;
  try {
    expect(await fixture.request(`${path}/options`)).toMatchObject({ compactContext: false });
    await expect(fixture.request(`${path}/compact`, {})).rejects.toThrow("ещё нет контекста");
    await fixture.send("Посмотри композицию", async () => {});
    await fixture.waitForIdle();
    expect(await fixture.request(`${path}/options`)).toMatchObject({ compactContext: true });
    await fixture.request(`${path}/clear`, {});
    expect(await fixture.request(`${path}/options`)).toMatchObject({ compactContext: false });
    await fixture.send("Посмотри снова", async () => {});
    await fixture.waitForIdle();
    expect(await fixture.request(`${path}/options`)).toMatchObject({ compactContext: true });
    fixture.setCompactContextSupport(false);
    await expect(fixture.request(`${path}/compact`, {})).rejects.toThrow(
      "WorkerDeck не поддерживает сжатие",
    );
    expect(await fixture.request(`${path}/options`)).toMatchObject({ compactContext: false });
  } finally {
    await fixture.close();
  }
}, 25_000);

test("Codex waits for a compaction after server restart and saves an unknown outcome", async () => {
  const fixture = await chatFixture();
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const path = `/projects/${fixture.projectId}/chat/codex`;
  try {
    await fixture.send("Добавь сценарий", async ({ workspace }) => {
      await Bun.write(join(workspace, "scenario.md"), "Сценарий после правки.");
    });
    const before = await fixture.waitForIdle();
    expect(before.undo).toBeDefined();
    const messageId = crypto.randomUUID();
    await fixture.compact(
      async () => {
        fixture.setSessionStatus("running");
        started.resolve();
        await finish.promise;
      },
      undefined,
      messageId,
    );
    await started.promise;
    fixture.setSessionsAvailable(false);
    await fixture.restart();

    expect(await fixture.chat()).toMatchObject({
      running: true,
      issue: expect.stringContaining("WorkerDeck"),
    });
    await expect(fixture.request(`${path}/send`, { text: "Продолжай" })).rejects.toThrow();
    fixture.setSessionsAvailable(true);
    expect(await fixture.chat()).toMatchObject({
      running: true,
      issue: expect.stringContaining("выполняется"),
    });
    for (const action of ["clear", "compact"]) {
      await expect(fixture.request(`${path}/${action}`, {})).rejects.toThrow("активного запроса");
    }
    await expect(fixture.undo(before.undo!)).rejects.toThrow("активного запроса");

    finish.resolve();
    fixture.setSessionStatus("idle");
    const after = await fixture.waitForIdle();
    expect(after.issue).toContain("Итог сжатия контекста Codex неизвестен");
    expect(after.messages).toEqual(before.messages);
    expect(after.undo).toBe(before.undo);
    await fixture.restart();
    expect(await fixture.chat()).toMatchObject({ running: false, issue: after.issue });
    expect(await fixture.request(`${path}/compact`, { messageId })).toMatchObject({
      running: false,
      issue: after.issue,
    });
  } finally {
    finish.resolve();
    await fixture.close();
  }
}, 25_000);
