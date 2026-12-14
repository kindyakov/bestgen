import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { chatFixture } from "./agent-chat-fixture";
import { animationComposition, publishCard } from "./interactive-card-fixture";
import { saveVoiceSamples, voiceCard, voiceSamples } from "./interactive-voice-fixture";

test("the chat rejects unavailable voice samples and delivers the selected provider and voice", async () => {
  const fixture = await chatFixture(undefined, animationComposition);
  const chat = `/projects/${fixture.projectId}/chat/codex`;
  try {
    await saveVoiceSamples(fixture.state);
    await fixture.send("Покажи голоса", async ({ workspace, prompt }) => {
      const card = await publishCard(workspace, prompt, voiceCard);
      assert.equal(card.status, 0, card.output);
    });
    const initial = await fixture.waitForIdle();
    const entry = initial.messages.find((entry) => "interactive" in entry && entry.interactive);
    assert.ok(entry && "interactive" in entry && entry.interactive);
    const answer = (choice: string) => ({
      messageId: entry.id,
      action: "submit",
      values: { choice, comment: "" },
    });
    for (const choice of ["d".repeat(64), voiceSamples[2].sample])
      await expect(fixture.request(chat + "/interactive", answer(choice))).rejects.toThrow("422");
    const received = Promise.withResolvers<string>();
    fixture.onNextTurn(async ({ prompt }) => received.resolve(prompt));
    await fixture.request(chat + "/interactive", answer(voiceSamples[1].sample));
    expect(await received.promise).toContain(
      "Голос: Спокойный голос (routerai · fixture-tts · Puck)",
    );
    expect(await fixture.waitForIdle()).toMatchObject({
      messages: expect.arrayContaining([
        expect.objectContaining({
          id: entry.id,
          interactive: expect.objectContaining({ response: answer(voiceSamples[1].sample).values }),
        }),
      ]),
    });
  } finally {
    await fixture.close();
  }
}, 25_000);

test("the selected provider and model must match the saved sample", async () => {
  const fixture = await chatFixture(undefined, animationComposition);
  const chat = `/projects/${fixture.projectId}/chat/codex`;
  try {
    await saveVoiceSamples(fixture.state);
    await fixture.send("Покажи голоса", async ({ workspace, prompt }) => {
      const helper = /["'](\.bestgen-ui-[a-f0-9-]+\/publish\.mjs)["']/.exec(prompt)?.[1];
      assert.ok(helper);
      const listing = Bun.spawn([process.execPath, helper, "--voice-samples"], { cwd: workspace });
      const json = await new Response(listing.stdout).json();
      assert.equal(await listing.exited, 0);
      expect(json).toEqual([
        {
          sample: voiceSamples[0].sample,
          provider: "gemini",
          model: "fixture-tts",
          voice: "Puck",
        },
        {
          sample: voiceSamples[1].sample,
          provider: "routerai",
          model: "fixture-tts",
          voice: "Puck",
        },
      ]);
      const card = await publishCard(
        workspace,
        prompt,
        voiceCard.replace('provider="routerai"', 'provider="gemini"'),
      );
      assert.equal(card.status, 0, card.output);
    });
    const history = await fixture.waitForIdle();
    const entry = history.messages.find((entry) => "interactive" in entry && entry.interactive);
    assert.ok(entry);
    await expect(
      fixture.request(chat + "/interactive", {
        messageId: entry.id,
        action: "submit",
        values: { choice: voiceSamples[1].sample, comment: "" },
      }),
    ).rejects.toThrow("Образец этого голоса недоступен");
  } finally {
    await fixture.close();
  }
}, 25_000);
