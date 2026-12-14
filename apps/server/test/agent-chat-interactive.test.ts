import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { join } from "node:path";
import { chatFixture } from "./agent-chat-fixture";
import { interactiveCard, publishCard } from "./interactive-card-fixture";

const withFollowUp = interactiveCard.replace(
  '  Button(label="Отправить"',
  '  Button(label="Ещё", final=false, action=Event("more", {choice: $/choice, comment: $/comment}, userMessage="Покажи ещё две концепции в этой карточке.")),\n  Button(label="Отправить"',
);

test("a steer acknowledged after turn completion is delivered only once", async () => {
  const fixture = await chatFixture();
  const base = `/projects/${fixture.projectId}/chat/codex/interactive`;
  const shown = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const received = Promise.withResolvers<string>();
  const acknowledge = Promise.withResolvers<void>();
  let newTurns = 0;
  try {
    fixture.onSteer(async (text) => {
      received.resolve(text);
      await acknowledge.promise;
      return "delivered";
    });
    await fixture.send("Покажи концепции и продолжай", async ({ workspace, prompt }) => {
      const result = await publishCard(workspace, prompt, withFollowUp);
      assert.equal(result.status, 0, result.output);
      shown.resolve();
      await finish.promise;
    });
    await shown.promise;
    const card = (await fixture.chat()).messages.find((entry) => "interactive" in entry);
    assert.ok(card);
    fixture.onNextTurn(async () => {
      newTurns++;
    });
    const answer = {
      messageId: card.id,
      action: "more",
      values: { choice: "", comment: "В том же ходе" },
      submissionId: crypto.randomUUID(),
    };
    await fixture.request(base, answer);
    expect(await received.promise).toContain("В том же ходе");
    await expect(fixture.request(base, answer)).rejects.toThrow("422");
    const ended = fixture.nextTurnResult();
    finish.resolve();
    await ended;
    acknowledge.resolve();
    const complete = await fixture.waitForIdle();
    expect(newTurns).toBe(0);
    expect(
      complete.messages.filter((entry) => "text" in entry && entry.text.includes("В том же ходе")),
    ).toHaveLength(1);
    await fixture.request(base, answer);
    expect(await fixture.waitForIdle()).toEqual(complete);
  } finally {
    finish.resolve();
    acknowledge.resolve();
    await fixture.close();
  }
}, 25_000);

test("a refused steer can be canceled before the next turn", async () => {
  const fixture = await chatFixture();
  const base = `/projects/${fixture.projectId}/chat/codex/interactive`;
  const shown = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  try {
    await fixture.send("Покажи концепции и продолжай", async ({ workspace, prompt }) => {
      const result = await publishCard(workspace, prompt, withFollowUp);
      assert.equal(result.status, 0, result.output);
      shown.resolve();
      await finish.promise;
    });
    await shown.promise;
    const card = (await fixture.chat()).messages.find((entry) => "interactive" in entry);
    assert.ok(card);
    const answer = {
      messageId: card.id,
      action: "more",
      values: { choice: "", comment: "Отменённое поручение" },
      submissionId: crypto.randomUUID(),
    };
    await fixture.request(base, answer);
    const pending = await fixture.waitFor(async () => {
      const entry = (await fixture.chat()).messages.find((entry) => entry.id === card.id);
      return entry && "interactive" in entry && entry.interactive?.delivery?.status === "queued"
        ? entry.interactive.delivery
        : undefined;
    });
    await fixture.request(base + "-cancel", { messageId: card.id, deliveryId: pending.id });
    await expect(fixture.request(base, answer)).rejects.toThrow("422");
    finish.resolve();
    const complete = await fixture.waitForIdle();
    expect(JSON.stringify(complete.messages)).not.toContain("Отменённое поручение");
  } finally {
    finish.resolve();
    await fixture.close();
  }
}, 25_000);

test.each(["unavailable", "unknown"] as const)(
  "a steer ending with %s starts a new turn only after a definite refusal",
  async (outcome) => {
    const fixture = await chatFixture();
    const shown = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    const followUp = Promise.withResolvers<string>();
    try {
      fixture.onSteer(async () => outcome);
      await fixture.send("Покажи концепции и продолжай", async ({ workspace, prompt }) => {
        const result = await publishCard(workspace, prompt, withFollowUp);
        assert.equal(result.status, 0, result.output);
        shown.resolve();
        await finish.promise;
      });
      await shown.promise;
      const card = (await fixture.chat()).messages.find((entry) => "interactive" in entry);
      assert.ok(card);
      fixture.onNextTurn(async ({ prompt }) => {
        followUp.resolve(prompt);
      });
      await fixture.request(`/projects/${fixture.projectId}/chat/codex/interactive`, {
        messageId: card.id,
        action: "more",
        values: { choice: "", comment: "Пример уточнения" },
      });
      finish.resolve();
      if (outcome === "unavailable") {
        expect(await followUp.promise).toContain(
          "Комментарий: Пример уточнения\n\nКарточка A2UI: concepts",
        );
      }
      const complete = await fixture.waitForIdle();
      const delivered = complete.messages.filter(
        (entry) => "text" in entry && entry.text.includes("Пример уточнения"),
      );
      expect(delivered).toHaveLength(outcome === "unavailable" ? 1 : 0);
      if (outcome === "unknown") {
        const marked = complete.messages.find(({ id }) => id === card.id);
        expect(marked).toMatchObject({ interactive: { delivery: { status: "unknown" } } });
        await fixture.restart();
        expect((await fixture.chat()).messages.find(({ id }) => id === card.id)).toEqual(marked);
      }
    } finally {
      finish.resolve();
      await fixture.close();
    }
  },
  25_000,
);

test("an intermediate instruction sends its comment and leaves the card active", async () => {
  const fixture = await chatFixture();
  const base = `/projects/${fixture.projectId}/chat/codex/interactive`;
  try {
    await fixture.send("Покажи концепции", async ({ workspace, prompt }) => {
      const result = await publishCard(workspace, prompt, withFollowUp);
      assert.equal(result.status, 0, result.output);
    });
    const card = (await fixture.waitForIdle()).messages.find((entry) => "interactive" in entry);
    assert.ok(card);
    fixture.onNextTurn(async ({ prompt }) => {
      expect(prompt).toContain(
        "Покажи ещё две концепции в этой карточке.\nКомментарий: Больше контраста.",
      );
    });
    await fixture.request(base, {
      messageId: card.id,
      action: "more",
      values: { choice: "", comment: "Больше контраста." },
    });
    expect((await fixture.waitForIdle()).messages.find(({ id }) => id === card.id)).toEqual(card);
  } finally {
    await fixture.close();
  }
}, 25_000);

test("an Express patch updates only one of two cards and replies work in reverse order", async () => {
  const fixture = await chatFixture();
  const base = `/projects/${fixture.projectId}/chat/codex/interactive`;
  const source = interactiveCard.replace("RadioGroup(", 'RadioGroup(id="options", ');
  const update = `<a2ui>
surface("concepts", update=true)
options = RadioGroup(label="Новые концепции", options=[
  {label: "Плакат", value: "poster"}, {label: "Карта", value: "map"}
], value=$/choice)
</a2ui>`;
  try {
    await fixture.send("Покажи две карточки", async ({ workspace, prompt }) => {
      for (const card of [source, source.replace('"concepts"', '"captions"')]) {
        const result = await publishCard(workspace, prompt, card);
        assert.equal(result.status, 0, result.output);
      }
    });
    const [first, second] = (await fixture.waitForIdle()).messages.filter(
      (entry) => "interactive" in entry,
    );
    assert.ok(first && second);
    await fixture.send("Обнови одну карточку", async ({ workspace, prompt }) => {
      const changed = await publishCard(workspace, prompt, update);
      assert.equal(changed.status, 0, changed.output);
      const invalid = await publishCard(workspace, prompt, update.replace("RadioGroup", "Unknown"));
      assert.equal(invalid.status, 1, invalid.output);
    });
    const updated = await fixture.waitForIdle();
    expect(updated.messages.find(({ id }) => id === second.id)).toEqual(second);
    expect(JSON.stringify(updated.messages.find(({ id }) => id === first.id))).toContain("poster");
    const answer = (messageId: string, choice: string) => ({
      messageId,
      action: "submit",
      values: { choice, comment: "Сохранить подписи." },
    });
    await expect(fixture.request(base, answer(first.id, "ink"))).rejects.toThrow("Выберите");
    for (const [id, choice] of [
      [second.id, "ink"],
      [first.id, "poster"],
    ] as const) {
      fixture.onNextTurn(async ({ prompt }) => {
        expect(prompt).toContain(`(${choice})\nКомментарий: Сохранить подписи.`);
      });
      await fixture.request(base, answer(id, choice));
      await fixture.waitForIdle();
    }
  } finally {
    await fixture.close();
  }
}, 15_000);

test("a Codex card rejects an unknown action without changing the project", async () => {
  const fixture = await chatFixture();
  const base = `/projects/${fixture.projectId}/chat/codex`;
  const composition = Bun.file(join(fixture.folder, "index.html"));
  const original = await composition.text();
  const publications: { status: number; output: string }[] = [];
  let origin: [string, number] | undefined;
  try {
    await fixture.send(
      "Покажи выбор оформления",
      async ({ workspace, prompt, sessionId, conversation }) => {
        origin = [sessionId, conversation];
        publications.push(
          await publishCard(workspace, prompt, interactiveCard.replace("RadioGroup", "Unknown")),
        );
        publications.push(await publishCard(workspace, prompt));
      },
    );
    const chat = await fixture.waitForIdle();
    expect(publications[0]).toMatchObject({
      status: 1,
      output: expect.stringContaining("Unknown"),
    });
    expect(publications[1]).toMatchObject({ status: 0 });
    const entries = chat.messages.filter((entry) => "interactive" in entry);
    expect(entries).toHaveLength(1);
    const [entry] = entries;
    assert.ok(entry && origin);
    await expect(
      fixture.request(base + "/interactive", {
        messageId: entry.id,
        action: "delete_project",
        values: { choice: "ink", comment: "" },
      }),
    ).rejects.toThrow("422");
    expect(await fixture.chat()).toEqual(chat);
    expect(await composition.text()).toBe(original);

    const answer = {
      messageId: entry.id,
      action: "submit",
      values: { choice: "ink", comment: "Крупнее заголовки." },
    };
    await expect(
      fixture.request(base + "/interactive", {
        ...answer,
        values: { ...answer.values, choice: "invalid" },
      }),
    ).rejects.toThrow("422");

    const seen: [string, number][] = [];
    fixture.onNextTurn(async ({ prompt, sessionId, conversation }) => {
      seen.push([sessionId, conversation]);
      expect(prompt).toContain(
        "Продолжи с выбранной концепцией.\nВыбор: Атлас (ink)\nКомментарий: Крупнее заголовки.",
      );
    });
    const results = await Promise.allSettled([
      fixture.request(base + "/interactive", answer),
      fixture.request(base + "/interactive", answer),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    const completed = await fixture.waitForIdle();
    expect(seen).toEqual([origin]);
    expect(completed.messages.find(({ id }) => id === entry.id)).toMatchObject({
      interactive: { response: answer.values },
    });
    expect(
      completed.messages.filter((message) => "role" in message && message.role === "author"),
    ).toHaveLength(2);
    await fixture.restart();
    expect((await fixture.chat()).messages).toEqual(completed.messages);
    await expect(fixture.request(base + "/interactive", answer)).rejects.toThrow("422");
  } finally {
    await fixture.close();
  }
}, 15_000);

test("a card from another video variant or a prior Codex context cannot start a turn", async () => {
  const fixture = await chatFixture();
  const base = `/projects/${fixture.projectId}/chat/codex`;
  try {
    await fixture.send("Покажи выбор", async ({ workspace, prompt }) => {
      const result = await publishCard(workspace, prompt);
      assert.equal(result.status, 0, result.output);
    });
    const chat = await fixture.waitForIdle();
    const card = chat.messages.find((entry) => "role" in entry && entry.interactive);
    assert.ok(card);
    const ask = {
      messageId: card.id,
      action: "submit",
      values: { choice: "ink", comment: "Старый контекст" },
    };
    const otherFolder = join(fixture.folder, "..", "other-variant");
    await Bun.write(
      join(otherFolder, "index.html"),
      await Bun.file(join(fixture.folder, "index.html")).text(),
    );
    const other = await fixture.request("/projects/open", { folder: otherFolder });
    await expect(
      fixture.request(`/projects/${other.projectId}/chat/codex/interactive`, ask),
    ).rejects.toThrow("отсутствует в этом чате");
    await fixture.request(base + "/clear", {});
    await expect(fixture.request(base + "/interactive", ask)).rejects.toThrow(
      "Контекст карточки изменился",
    );
    expect((await fixture.chat()).messages).toEqual(chat.messages);
  } finally {
    await fixture.close();
  }
}, 15_000);
