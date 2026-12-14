import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { join } from "node:path";
import { chatFixture } from "./agent-chat-fixture";
import { animationExample as animation } from "@bestgen/interactive-chat/examples/animation";
import { animationComposition, publishCard } from "./interactive-card-fixture";

test("the animation card validates its published range and delivers parameters with the target scene", async () => {
  const fixture = await chatFixture(undefined, animationComposition);
  const replyPath = `/projects/${fixture.projectId}/chat/codex/interactive`;
  const composition = Bun.file(join(fixture.folder, "index.html"));
  const original = await composition.text();
  const source = animation.replace('{label: "Вверх", value: "up"}, ', "");
  try {
    await fixture.send("Настрой анимацию вступления", async ({ workspace, prompt }) => {
      const invalid = await publishCard(workspace, prompt, source.replace("= 0.6", "= 4"));
      assert.equal(invalid.status, 1, invalid.output);
      const result = await publishCard(workspace, prompt, source);
      assert.equal(result.status, 0, result.output);
    });
    const pending = await fixture.waitForIdle();
    const card = pending.messages.find((entry) => "role" in entry && entry.interactive);
    assert.ok(card);
    const answer = {
      messageId: card.id,
      action: "submit",
      values: { duration: 1.4, direction: "left", smooth: true },
    };
    await expect(
      fixture.request(replyPath, { ...answer, values: { ...answer.values, duration: 2.1 } }),
    ).rejects.toThrow("допустимую длительность");
    await expect(
      fixture.request(replyPath, { ...answer, values: { ...answer.values, duration: 1.45 } }),
    ).rejects.toThrow("допустимую длительность");
    await expect(
      fixture.request(replyPath, { ...answer, values: { ...answer.values, direction: "up" } }),
    ).rejects.toThrow("направление анимации из карточки");
    await expect(
      fixture.request(replyPath, { ...answer, shownText: "Сцена: outro" }),
    ).rejects.toThrow("Поручение изменилось");
    expect(await fixture.chat()).toEqual(pending);

    const prompts: string[] = [];
    fixture.onNextTurn(async ({ prompt }) => {
      prompts.push(prompt);
    });
    await fixture.request(replyPath, answer);
    const complete = await fixture.waitForIdle();
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain(
      "Продолжи с выбранной анимацией.\nСцена: intro\nДлительность: 1.4 с\nНаправление: Влево (left)\nПлавность: включена",
    );
    expect(complete.messages.find(({ id }) => id === card.id)).toMatchObject({
      interactive: { response: answer.values },
    });
    expect(await composition.text()).toBe(original);
    await fixture.restart();
    expect((await fixture.chat()).messages).toEqual(complete.messages);
  } finally {
    await fixture.close();
  }
}, 15_000);
