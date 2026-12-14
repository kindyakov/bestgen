import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { join } from "node:path";
import { animationExample } from "@bestgen/interactive-chat/examples/animation";
import { chatFixture } from "./agent-chat-fixture";
import { animationComposition, interactiveCard, publishCard } from "./interactive-card-fixture";

test("refreshing an addressed media component captures new bytes at the same path", async () => {
  const fixture = await chatFixture(undefined, animationComposition);
  const source = interactiveCard.replace(
    "Text(text=",
    'HtmlPreview(id="preview", src="a.html", title="A"), HtmlPreview(src="b.html", title="B"), Text(text=',
  );
  const update = `<a2ui>
surface("concepts", update=true)
preview = HtmlPreview(src="a.html", title="A")
</a2ui>`;
  try {
    await fixture.send("Покажи макеты", async ({ workspace, prompt }) => {
      await Bun.write(join(workspace, "a.html"), "<h1>A original</h1>");
      await Bun.write(join(workspace, "b.html"), "<h1>B original</h1>");
      const card = await publishCard(workspace, prompt, source);
      assert.equal(card.status, 0, card.output);
    });
    const saved = await fixture.waitForIdle();
    const original = saved.messages.flatMap((entry) =>
      "role" in entry && entry.interactive ? [entry.interactive.snapshots] : [],
    )[0];
    assert.ok(original);
    await fixture.send("Обнови первый макет", async ({ workspace, prompt }) => {
      await Bun.write(join(workspace, "a.html"), "<h1>A refreshed</h1>");
      await Bun.write(join(workspace, "b.html"), "<h1>B on disk</h1>");
      const card = await publishCard(workspace, prompt, update);
      assert.equal(card.status, 0, card.output);
    });
    const updated = await fixture.waitForIdle();
    const snapshots = updated.messages.flatMap((entry) =>
      "role" in entry && entry.interactive ? [entry.interactive.snapshots] : [],
    )[0];
    const before = original["html:a.html"];
    const after = snapshots?.["html:a.html"];
    assert.ok(before && "mediaId" in before && after && "mediaId" in after);
    expect(after.mediaId).not.toBe(before.mediaId);
    expect(snapshots?.["html:b.html"]).toEqual(original["html:b.html"]);
    const media = (id: string) =>
      fixture
        .fetch(`/projects/${fixture.projectId}/chat/codex/interactive-media/${id}`)
        .then((r) => r.text());
    expect(await media(before.mediaId)).toContain("A original");
    expect(await media(after.mediaId)).toContain("A refreshed");
  } finally {
    await fixture.close();
  }
}, 25_000);

test("animation publication requires an existing scene in the addressed variant", async () => {
  const fixture = await chatFixture(undefined, animationComposition);
  try {
    await fixture.send("Покажи анимацию", async ({ workspace, prompt }) => {
      const invalid = await publishCard(
        workspace,
        prompt,
        animationExample.replace('"intro"', '"missing"'),
      );
      expect(invalid.status).toBe(1);
      expect(invalid.output).toContain("missing");
      const valid = await publishCard(workspace, prompt, animationExample);
      assert.equal(valid.status, 0, valid.output);
    });
    expect(
      (await fixture.waitForIdle()).messages.filter((entry) => "interactive" in entry),
    ).toHaveLength(1);
  } finally {
    await fixture.close();
  }
}, 25_000);
