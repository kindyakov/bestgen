import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chatFixture } from "./agent-chat-fixture";

const variantSettings = {
  mode: "custom",
  settings: { provider: "gemini", model: "gemini-3.8-flash-tts", voice: "Kore" },
};
const authored = [{ word: "Kubernetes", pronunciation: "Кубернетис" }];
const agent = [{ word: "Kubernetes", pronunciation: "Кубернетес" }];
const later = [{ word: "Kubernetes", pronunciation: "Кубернэтэс" }];

test("one chat undo restores narration and protects a later change to pronunciation", async () => {
  const fixture = await chatFixture();
  try {
    const settings = `/projects/${fixture.projectId}/narration/settings`;
    const dictionary = `${settings}/pronunciation`;
    await fixture.request(settings, variantSettings, "PUT");
    await fixture.request(dictionary, { entries: authored }, "PUT");
    await Bun.write(join(fixture.folder, "narration.md"), "Исходный текст");
    await fixture.send("Поправь голос, текст и произношение", async ({ workspace }) => {
      await Bun.write(join(workspace, "narration.md"), "Правка агента");
      await Bun.write(
        join(workspace, ".bestgen-narration-settings.json"),
        JSON.stringify({
          ...variantSettings,
          settings: { ...variantSettings.settings, voice: "Puck" },
        }),
      );
      await Bun.write(join(workspace, ".bestgen-pronunciation.json"), JSON.stringify(agent));
      expect(await fixture.request(dictionary)).toEqual({ entries: authored });
      expect(await fixture.request(settings)).toMatchObject({ effective: { voice: "Kore" } });
    });
    const applied = await fixture.waitForIdle();
    expect(applied.issue).toBeUndefined();
    expect(applied.undo).toBeDefined();
    expect(await fixture.request(settings)).toMatchObject({ effective: { voice: "Puck" } });
    expect(await fixture.request(dictionary)).toEqual({ entries: agent });
    await fixture.request(dictionary, { entries: later }, "PUT");
    expect(await fixture.undo(applied.undo!)).toEqual({
      conflicts: [".bestgen-pronunciation.json"],
    });
    expect(await readFile(join(fixture.folder, "narration.md"), "utf8")).toBe("Правка агента");
    expect(await fixture.request(dictionary)).toEqual({ entries: later });
    await fixture.restart();
    expect((await fixture.chat()).undo).toBe(applied.undo);
    await fixture.undo(applied.undo!, true);
    expect(await readFile(join(fixture.folder, "narration.md"), "utf8")).toBe("Исходный текст");
    expect(await fixture.request(settings)).toMatchObject({ effective: { voice: "Kore" } });
    expect(await fixture.request(dictionary)).toEqual({ entries: authored });
  } finally {
    await fixture.close();
  }
}, 30_000);
