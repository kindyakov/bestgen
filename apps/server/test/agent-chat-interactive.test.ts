import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { join } from "node:path";
import { chatFixture } from "./agent-chat-fixture";
import { interactiveCard, publishCard } from "./interactive-card-fixture";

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
