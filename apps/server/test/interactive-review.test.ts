import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { compileSurface } from "../src/features/agent-turns/interactive/publication/compile-surface";
import { chatFixture } from "./agent-chat-fixture";
import { publishCard } from "./interactive-card-fixture";

const source = `<a2ui>
surface("review")
$/approved = { first: false, second: false, third: false }
root = Card(child=Column(children=[
  Alert(text="Review the suggestions"),
  Accordion(title="Details", child=Markdown(text="**First** suggestion")),
  Checkbox(label="First edit", value=$/approved/first),
  Divider(),
  Checkbox(label="Second edit", value=$/approved/second),
  Checkbox(label="Third edit", value=$/approved/third),
  Button(label="Send", action=Event("submit", {approved: $/approved}, userMessage="Apply the approved edits."))
]))
</a2ui>`;

test("the author can review independently selectable suggestions", () => {
  expect(compileSurface(source).surfaceId).toBe("review");
});

test("only approved published suggestions reach the agent", async () => {
  const fixture = await chatFixture();
  try {
    await fixture.send("Review the video", async ({ workspace, prompt }) => {
      const result = await publishCard(workspace, prompt, source);
      assert.equal(result.status, 0, result.output);
    });
    const card = (await fixture.waitForIdle()).messages.find((entry) => "interactive" in entry);
    assert.ok(card);
    const base = `/projects/${fixture.projectId}/chat/codex/interactive`;
    const request = (approved: Record<string, boolean>) => ({
      messageId: card.id,
      action: "submit",
      values: { approved },
    });
    await expect(
      fixture.request(base, request({ first: false, second: false, third: false })),
    ).rejects.toThrow();
    await expect(
      fixture.request(base, request({ first: true, second: false, third: false, forged: true })),
    ).rejects.toThrow();
    const seen = Promise.withResolvers<string>();
    fixture.onNextTurn(async ({ prompt }) => seen.resolve(prompt));
    await fixture.request(base, request({ first: false, second: true, third: true }));
    const prompt = await seen.promise;
    expect(prompt).toContain("- Second edit (second)");
    expect(prompt).toContain("- Third edit (third)");
    expect(prompt).not.toContain("First edit");
    const complete = await fixture.waitForIdle();
    expect(complete.messages.find((entry) => entry.id === card.id)).toMatchObject({
      interactive: { response: { approved: { first: false, second: true, third: true } } },
    });
    await fixture.restart();
    expect((await fixture.chat()).messages).toEqual(complete.messages);
  } finally {
    await fixture.close();
  }
}, 15000);
