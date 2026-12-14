import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { chatFixture } from "./agent-chat-fixture";
import { interactiveCard, publishCard } from "./interactive-card-fixture";

test("a restored card delivers its choice and the original question to a replacement session", async () => {
  const fixture = await chatFixture();
  let originalSession: string | undefined;
  let received = 0;
  try {
    await fixture.send("Сравни стили для вступления.", async ({ workspace, prompt, sessionId }) => {
      originalSession = sessionId;
      const card = await publishCard(workspace, prompt);
      assert.equal(card.status, 0, card.output);
    });
    const saved = await fixture.waitForIdle();
    const card = saved.messages.find((entry) => "role" in entry && entry.interactive);
    assert.ok(card);
    fixture.loseSession();
    await fixture.restart();
    expect((await fixture.chat()).messages).toEqual(saved.messages);
    fixture.onNextTurn(async ({ prompt, sessionId }) => {
      received++;
      expect(sessionId).not.toBe(originalSession);
      expect(prompt).toContain("Выбор: Атлас (ink)\nКомментарий: Крупнее заголовки.");
      expect(prompt).toContain("Сравни стили для вступления.");
      expect(prompt).toContain("Выберите оформление");
    });
    await fixture.request(`/projects/${fixture.projectId}/chat/codex/interactive`, {
      messageId: card.id,
      action: "submit",
      values: { choice: "ink", comment: "Крупнее заголовки." },
    });
    const answered = await fixture.waitForIdle();
    expect(answered.messages.find(({ id }) => id === card.id)).toMatchObject({
      interactive: { response: { choice: "ink", comment: "Крупнее заголовки." } },
    });
    await fixture.restart();
    expect((await fixture.chat()).messages).toEqual(answered.messages);
    expect(received).toBe(1);
  } finally {
    await fixture.close();
  }
}, 25_000);

test("a replacement session can update the continued card, while other cards stay scoped to their session", async () => {
  const fixture = await chatFixture();
  try {
    const intermediate = interactiveCard
      .replace("Button(label=", "Button(final=false, label=")
      .replace("Text(text=", 'Text(id="heading", text=');
    await fixture.send("Предложи варианты", async ({ workspace, prompt }) => {
      for (const id of ["concepts", "captions"]) {
        const published = await publishCard(
          workspace,
          prompt,
          intermediate.replace('"concepts"', `"${id}"`),
        );
        assert.equal(published.status, 0, published.output);
      }
    });
    const saved = await fixture.waitForIdle();
    const [target, other] = saved.messages.filter((entry) => "role" in entry && entry.interactive);
    assert.ok(target && other);
    fixture.loseSession();
    await fixture.restart();
    fixture.onNextTurn(async ({ workspace, prompt }) => {
      const updated = `<a2ui>
surface("concepts", update=true)
heading = Text(text="Выберите новое оформление", variant="heading")
</a2ui>`;
      const allowed = await publishCard(workspace, prompt, updated);
      assert.equal(allowed.status, 0, allowed.output);
      const refused = await publishCard(
        workspace,
        prompt,
        updated.replace('"concepts"', '"captions"'),
      );
      expect(refused.status).not.toBe(0);
    });
    await fixture.request(`/projects/${fixture.projectId}/chat/codex/interactive`, {
      messageId: target.id,
      action: "submit",
      values: { choice: "ink", comment: "Нужны ещё варианты." },
    });
    const updated = await fixture.waitForIdle();
    expect(JSON.stringify(updated.messages.find(({ id }) => id === target.id))).toContain(
      "Выберите новое оформление",
    );
    expect(updated.messages.find(({ id }) => id === other.id)).toEqual(other);
  } finally {
    await fixture.close();
  }
}, 25_000);

test("the agent can close only the named card and it stays visible after restart", async () => {
  const fixture = await chatFixture();
  try {
    await fixture.send("Покажи две карточки и закрой первую", async ({ workspace, prompt }) => {
      for (const id of ["concepts", "captions"]) {
        const result = await publishCard(
          workspace,
          prompt,
          interactiveCard.replace('"concepts"', `"${id}"`),
        );
        assert.equal(result.status, 0, result.output);
      }
      const helper = /["'](\.bestgen-ui-[a-f0-9-]+\/publish\.mjs)["']/.exec(prompt)?.[1];
      assert.ok(helper);
      const child = Bun.spawn([process.execPath, helper, "close", "concepts"], {
        cwd: workspace,
        stdout: "pipe",
        stderr: "pipe",
        timeout: 5000,
      });
      assert.equal(await child.exited, 0, await new Response(child.stderr).text());
    });
    const saved = await fixture.waitForIdle();
    const cards = saved.messages.flatMap((entry) =>
      "role" in entry && entry.interactive ? [entry.interactive] : [],
    );
    expect(cards.map(({ surfaceId, closed }) => [surfaceId, closed])).toEqual([
      ["concepts", true],
      ["captions", undefined],
    ]);
    await fixture.restart();
    expect((await fixture.chat()).messages).toEqual(saved.messages);
  } finally {
    await fixture.close();
  }
}, 25_000);

test("the author can close one of two cards while Codex is publishing, and restart restores their order", async () => {
  const fixture = await chatFixture();
  const published = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  try {
    await fixture.send("Покажи две карточки", async ({ workspace, prompt }) => {
      for (const id of ["concepts", "captions"]) {
        const result = await publishCard(
          workspace,
          prompt,
          interactiveCard.replace('"concepts"', `"${id}"`),
        );
        assert.equal(result.status, 0, result.output);
      }
      published.resolve();
      await finish.promise;
    });
    await published.promise;
    const saved = await fixture.chat();
    const [first, second] = saved.messages.filter((entry) => "role" in entry && entry.interactive);
    assert.ok(first && second);
    const base = `/projects/${fixture.projectId}/chat/codex`;
    await fixture.request(base + "/interactive-close", { messageId: first.id });
    await fixture.restart();
    const restored = await fixture.chat();
    expect(restored.messages.map(({ id }) => id)).toEqual(saved.messages.map(({ id }) => id));
    expect(restored.messages.find(({ id }) => id === first.id)).toMatchObject({
      interactive: { closed: true },
    });
    expect(restored.messages.find(({ id }) => id === second.id)).toEqual(second);
    await expect(
      fixture.request(base + "/interactive", {
        messageId: first.id,
        action: "submit",
        values: { choice: "ink", comment: "" },
      }),
    ).rejects.toThrow("закрыто");
  } finally {
    finish.resolve();
    await fixture.close();
  }
}, 25_000);
