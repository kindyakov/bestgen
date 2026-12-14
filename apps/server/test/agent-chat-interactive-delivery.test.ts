import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { chatFixture } from "./agent-chat-fixture";
import { animationComposition, publishCard } from "./interactive-card-fixture";

test.each([
  "negative acknowledgement",
  "changed attach generation",
  "generation replaced during intent write",
] as const)(
  "a %s keeps the card editable and can be retried",
  async (reason) => {
    const fixture = await chatFixture(undefined, animationComposition);
    try {
      await fixture.send("Покажи стили", async ({ workspace, prompt }) => {
        const card = await publishCard(workspace, prompt);
        assert.equal(card.status, 0, card.output);
      });
      const saved = await fixture.waitForIdle();
      const card = saved.messages.find((entry) => "role" in entry && entry.interactive);
      assert.ok(card);
      const request = {
        messageId: card.id,
        action: "submit",
        submissionId: randomUUID(),
        values: { choice: "ink", comment: "Нужно добавить подробности." },
      };
      const url = `/projects/${fixture.projectId}/chat/codex/interactive`;
      if (reason === "negative acknowledgement") fixture.refuseNextPrompt();
      else if (reason === "changed attach generation") fixture.setAttachedConversation(2);
      else fixture.replaceNextAttachment(2);
      await fixture.request(url, request);
      const failed = await fixture.waitForIdle();
      expect(failed.messages.some(({ id }) => id === request.submissionId)).toBe(false);
      expect(failed.messages.find(({ id }) => id === card.id)).toMatchObject({
        interactive: { delivery: { status: "failed" } },
      });
      fixture.setAttachedConversation();
      await fixture.restart();
      let turns = 0;
      fixture.onNextTurn(async ({ prompt }) => {
        turns++;
        expect(prompt).toContain(request.values.comment);
      });
      await fixture.request(url, request);
      const delivered = await fixture.waitForIdle();
      expect(delivered.messages.find(({ id }) => id === card.id)).toMatchObject({
        interactive: { response: request.values },
      });
      expect(turns).toBe(1);
    } finally {
      await fixture.close();
    }
  },
  25_000,
);

test.each(["acknowledged", "unconfirmed"] as const)(
  "restart during an active turn preserves a steer that is %s",
  async (outcome) => {
    const fixture = await chatFixture(undefined, animationComposition);
    const published = Promise.withResolvers<void>();
    const steered = Promise.withResolvers<void>();
    const releaseTurn = Promise.withResolvers<void>();
    const releaseAck = Promise.withResolvers<void>();
    try {
      fixture.onSteer(async () => {
        steered.resolve();
        if (outcome === "unconfirmed") await releaseAck.promise;
        return "delivered";
      });
      await fixture.send("Покажи стили и продолжай", async ({ workspace, prompt }) => {
        const publishedCard = await publishCard(workspace, prompt);
        assert.equal(publishedCard.status, 0, publishedCard.output);
        published.resolve();
        await releaseTurn.promise;
      });
      await published.promise;
      const card = (await fixture.chat()).messages.find((entry) => "interactive" in entry);
      assert.ok(card);
      const url = `/projects/${fixture.projectId}/chat/codex/interactive`;
      const answer = {
        messageId: card.id,
        action: "submit",
        values: { choice: "ink", comment: "" },
        submissionId: randomUUID(),
      };
      await fixture.request(url, answer);
      await steered.promise;
      if (outcome === "acknowledged") {
        await fixture.waitFor(async () =>
          (await fixture.chat()).messages.find(({ id }) => id === answer.submissionId),
        );
      }
      await fixture.restart();
      const restored = await fixture.chat();
      if (outcome === "acknowledged") {
        expect(restored.messages.filter(({ id }) => id === answer.submissionId)).toHaveLength(1);
        expect(restored.messages.find(({ id }) => id === card.id)).toMatchObject({
          interactive: { response: answer.values },
        });
      } else {
        expect(restored.messages.some(({ id }) => id === answer.submissionId)).toBe(false);
        expect(restored.messages.find(({ id }) => id === card.id)).toMatchObject({
          interactive: { delivery: { status: "unknown" } },
        });
      }
      await expect(fixture.request(url, answer)).rejects.toThrow("422");
      releaseAck.resolve();
    } finally {
      releaseTurn.resolve();
      releaseAck.resolve();
      await fixture.close();
    }
  },
  25_000,
);

test.each([true, false])(
  "a long full review is delivered with steer capability %s",
  async (supportsSteer) => {
    const fixture = await chatFixture(undefined, animationComposition);
    fixture.setSteerSupport(supportsSteer);
    const published = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const received = Promise.withResolvers<string>();
    try {
      const ids = Array.from({ length: 37 }, (_, i) => `change${i}_${"a".repeat(68)}`);
      const labels = ids.map((_, i) => `Правка ${i} `.padEnd(300, "я"));
      const instruction = "Примени выбранные правки.";
      const source = `<a2ui>
surface("review")
${ids.map((id) => `$/approved/${id} = false`).join("\n")}
root = Column(children=[
  ${ids.map((id, i) => `Checkbox(label="${labels[i]}", value=$/approved/${id})`).join(",\n  ")},
  Button(label="Отправить", action=Event("submit", {approved: $/approved}, userMessage="${instruction}"))
])
</a2ui>`;
      fixture.onSteer(async (text) => {
        received.resolve(text);
        return "delivered";
      });
      await fixture.send("Проверь монтаж", async ({ workspace, prompt }) => {
        const result = await publishCard(workspace, prompt, source);
        assert.equal(result.status, 0, result.output);
        published.resolve();
        await release.promise;
      });
      await published.promise;
      const authorReview = (await fixture.chat()).messages.find((entry) => "interactive" in entry);
      assert.ok(authorReview);
      const shownText = [instruction, ...ids.map((id, i) => `- ${labels[i]} (${id})`)].join("\n");
      const answer = {
        messageId: authorReview.id,
        submissionId: randomUUID(),
        action: "submit",
        values: { approved: Object.fromEntries(ids.map((id) => [id, true])) },
        shownText,
      };
      expect(shownText.length).toBeGreaterThan(8000);
      fixture.onNextTurn(async ({ prompt }) => {
        received.resolve(prompt);
      });
      await fixture.request(`/projects/${fixture.projectId}/chat/codex/interactive`, answer);
      if (!supportsSteer) release.resolve();
      expect(await received.promise).toContain(shownText);
      release.resolve();
      const done = await fixture.waitForIdle();
      expect(done.messages.filter(({ id }) => id === answer.submissionId)).toHaveLength(1);
    } finally {
      release.resolve();
      await fixture.close();
    }
  },
  25_000,
);
