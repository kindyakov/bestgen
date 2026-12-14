import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { join } from "node:path";
import { mkdir } from "node:fs/promises";
import { chatFixture } from "./agent-chat-fixture";
import { publishCard } from "./interactive-card-fixture";
import { styleComparison, writeStyleComparisonAssets } from "./style-comparison-fixture";

const comparison = `<a2ui>
surface("styles")
$/choice = ""
$/comment = ""
$/color = "#5949AD"
root = Card(child=Column(children=[
  RadioGroup(label="Концепция", options=[
    {label: "Атлас", value: "atlas"},
    {label: "Студия", value: "studio"},
    {label: "Дневник", value: "journal"}
  ], value=$/choice),
  ColorPicker(label="Акцент", value=$/color),
  TextArea(label="Пожелание", value=$/comment),
  Button(label="Отправить", action=Event("submit", {choice: $/choice, comment: $/comment, color: $/color}, userMessage="Продолжи с выбранной концепцией.")),
  ApplyStyle(styles={atlas: "Мелованная бумага, наборная типографика.", studio: "Крупный шрифт, яркие плашки.", journal: "Мягкий свет, ручные подписи."})
]))
</a2ui>`;

test("a published style changes the current variant only after explicit consent, once", async () => {
  const fixture = await chatFixture();
  const base = `/projects/${fixture.projectId}`;
  const chatPath = `${base}/chat/codex`;
  const designPath = `${base}/brief/design`;
  try {
    const original = await fixture.request(designPath);
    await fixture.send("Покажи три стиля", async ({ workspace, prompt }) => {
      const result = await publishCard(workspace, prompt, comparison);
      assert.equal(result.status, 0, result.output);
    });
    const { messages } = await fixture.waitForIdle();
    const card = messages.find((entry) => "role" in entry && entry.interactive);
    assert.ok(card, "The agent published a style card");
    expect(await fixture.request(designPath)).toEqual(original);
    const confirm = {
      messageId: card.id,
      action: "apply_style",
      values: { choice: "atlas", color: "#5949AD", comment: "Крупнее заголовки." },
    };
    await expect(
      fixture.request(`${chatPath}/interactive`, { ...confirm, action: "preview" }),
    ).rejects.toThrow("422");
    expect(await fixture.request(designPath)).toEqual(original);

    const results = await Promise.allSettled([
      fixture.request(`${chatPath}/interactive`, confirm),
      fixture.request(`${chatPath}/interactive`, confirm),
    ]);
    assert.deepEqual(
      results.map(({ status }) => status).sort(),
      ["fulfilled", "rejected"],
      JSON.stringify(
        results.map((result) => result.status === "rejected" && String(result.reason)),
      ),
    );
    const applied = await fixture.request(designPath);
    assert.equal(typeof applied.text, "string", JSON.stringify(applied));
    assert.match(applied.text, /Мелованная бумага, наборная типографика\./);
    expect(applied.text).toContain("#5949AD");
    expect(applied.text).toContain("Крупнее заголовки.");
    await fixture.restart();
    await expect(fixture.request(`${chatPath}/interactive`, confirm)).rejects.toThrow("422");
    expect(await fixture.request(designPath)).toEqual(applied);
    expect((await fixture.chat()).messages.find(({ id }) => id === card.id)).toMatchObject({
      interactive: { response: confirm.values, responseAction: "apply_style" },
    });
  } finally {
    await fixture.close();
  }
}, 15_000);

test("concept previews are preserved at publication and unavailable or foreign files are never served", async () => {
  const fixture = await chatFixture();
  const path = `/projects/${fixture.projectId}/chat/codex`;
  const before = await fixture.request(`/projects/${fixture.projectId}/brief/design`);
  try {
    await writeStyleComparisonAssets(fixture.folder);
    await fixture.send("Сравни макеты", async ({ workspace, prompt }) => {
      const forbidden = await publishCard(
        workspace,
        prompt,
        styleComparison.replace("assets/atlas.html", "../private.html"),
      );
      assert.equal(forbidden.status, 1, forbidden.output);
      assert.match(forbidden.output, /внутри варианта/);
      const misleading = await publishCard(
        workspace,
        prompt,
        styleComparison.replace('Event("submit"', 'Event("apply_style"'),
      );
      assert.equal(misleading.status, 1, misleading.output);
      assert.match(misleading.output, /Для применения стиля используй ApplyStyle/);
      await Bun.write(
        join(workspace, "assets/atlas.html"),
        '<p>Снимок Атласа</p><script>window.effect = true</script><img src="reference.webp">',
      );
      const good = await publishCard(
        workspace,
        prompt,
        styleComparison.replace("assets/journal.html", "assets/unavailable.html"),
      );
      assert.equal(good.status, 0, good.output);
    });
    const saved = (await fixture.waitForIdle()).messages.find(
      (entry) => "role" in entry && entry.interactive,
    );
    assert.ok(saved && "role" in saved && saved.interactive?.snapshots);
    const snapshots = saved.interactive.snapshots;
    assert.deepEqual(snapshots["html:assets/unavailable.html"], { unavailable: true });
    const atlas = snapshots["html:assets/atlas.html"];
    assert.ok(atlas && "mediaId" in atlas);
    await Bun.write(join(fixture.folder, "assets/atlas.html"), "Проект обновлён после публикации");
    await fixture.restart();
    const mediaUrl = `${path}/interactive-media/${atlas.mediaId}`;
    const response = await fixture.fetch(mediaUrl);
    assert.equal(response.status, 200);
    assert.match(
      response.headers.get("Content-Security-Policy") ?? "",
      /sandbox.*default-src 'none'.*script-src 'none'/,
    );
    const body = await response.text();
    assert.match(body, /Снимок Атласа/);
    assert.match(body, /data:image\/webp;base64/);
    assert.doesNotMatch(body, /window\.effect|Проект обновлён/);
    assert.deepEqual(await fixture.request(`/projects/${fixture.projectId}/brief/design`), before);

    const library = join(fixture.folder, "..", "image-library");
    await mkdir(library);
    const collection = await fixture.request("/library/create", {
      folder: library,
      name: "Референсы",
    });
    const form = new FormData();
    form.set("folder", library);
    form.set("collectionId", collection.id);
    form.set("kind", "image");
    form.set("file", Bun.file(join(fixture.folder, "assets/reference.webp")), "shore.webp");
    const upload = await fixture.fetch("/library/upload", { method: "POST", body: form });
    assert.equal(upload.status, 200);
    const { assets } = await fixture.request(`${path}/interactive-materials`, {
      libraryFolder: library,
    });
    assert.ok(assets.some((asset: { value: string }) => asset.value === "p:assets/reference.webp"));
    const reference = assets.find((asset: { source: string }) => asset.source === "library");
    assert.equal(reference.label, "Референсы · shore.webp");
    const selected = {
      messageId: saved.id,
      action: "apply_style",
      values: { choice: "studio", color: "#5949AD", asset: reference.value, comment: "" },
      libraryFolder: library,
    };
    await expect(
      fixture.request(`${path}/interactive`, {
        ...selected,
        values: { ...selected.values, asset: "p:assets/../index.html" },
      }),
    ).rejects.toThrow("422");
    await expect(
      fixture.request(`${path}/interactive`, { ...selected, variantId: "another" }),
    ).rejects.toThrow("422");
    assert.deepEqual(await fixture.request(`/projects/${fixture.projectId}/brief/design`), before);
    await fixture.request(`${path}/interactive`, selected);
    const { text } = await fixture.request(`/projects/${fixture.projectId}/brief/design`);
    const localPath = /^Материал: (assets\/library\/.*\.webp)$/m.exec(text)?.[1];
    assert.ok(localPath, text);
    assert.deepEqual(
      await Bun.file(join(fixture.folder, localPath)).bytes(),
      await Bun.file(join(fixture.folder, "assets/reference.webp")).bytes(),
    );
  } finally {
    await fixture.close();
  }
}, 15_000);
