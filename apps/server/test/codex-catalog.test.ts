import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import {
  applyCodexSettings,
  loadModels,
  queryModels,
  sessionModel,
} from "../src/features/agent-turns/session/codex-catalog";

const model = {
  id: "future",
  displayName: "Future",
  isDefault: true,
  supportedReasoningEfforts: [{ reasoningEffort: "custom" }],
};
async function* replies(...responses: object[]) {
  yield JSON.stringify({ id: 1, result: {} });
  yield JSON.stringify({ method: "notice" });
  for (const [i, result] of responses.entries()) yield JSON.stringify({ id: i + 2, result });
}
test("Codex discovery follows cursors, ignores hidden models and keeps per-model efforts", async () => {
  const sent: object[] = [];
  const live = await queryModels(
    replies(
      {
        data: [
          { ...model, id: "old", isDefault: false, supportedReasoningEfforts: [] },
          { ...model, id: "hidden", hidden: true },
        ],
        nextCursor: "next",
      },
      { data: [model] },
    ),
    (m) => sent.push(m),
  );
  expect(sent.at(-1)).toMatchObject({ method: "model/list", params: { cursor: "next" } });
  expect(live?.models).toEqual([
    { value: "old", displayName: "Future", reasoningEfforts: [] },
    { value: "future", displayName: "Future", reasoningEfforts: ["custom"] },
  ]);
  expect(sessionModel(live, "old")).toBe("old");
  expect(sessionModel(live, "removed")).toBe("future");
  expect(sessionModel(live)).toBe("future");
});
test("Empty, interrupted and looping lists use the WorkerDeck fallback", async () => {
  const partial = { data: [model], nextCursor: "same" };
  for (const lines of [replies({ data: [] }), replies(partial), replies(partial, partial)]) {
    expect(await queryModels(lines, () => {})).toBeUndefined();
  }
  expect(await loadModels(undefined)).toBeUndefined();
  expect(await loadModels("bestgen-nonexistent-codex-executable", 500)).toBeUndefined();
  expect(sessionModel(undefined, "previous")).toBe("previous");
});
test("Apply model before effort on the active runner and explicitly clear stale effort", () => {
  const commands: string[] = [];
  const handle = {
    setModel: (value: string) => commands.push("model " + value),
    setEffort: (value?: string) => commands.push("effort " + (value ?? "default")),
  };
  applyCodexSettings(handle, "future", "custom");
  applyCodexSettings(handle, undefined, null);
  applyCodexSettings(handle);
  expect(commands).toEqual(["model future", "effort custom", "effort default"]);
});

test("the model catalog process cannot inherit narration keys", async () => {
  const directory = await mkdtemp(join(tmpdir(), "bestgen-catalog-env-"));
  const oldCwd = process.cwd();
  const keys = ["GEMINI_API_KEY", "ROUTERAI_API_KEY", "POLZA_API_KEY"] as const;
  const previous = keys.map((key) => process.env[key]);
  try {
    for (const key of keys) process.env[key] = "test-only";
    await writeFile(
      join(directory, "app-server"),
      `
      await Bun.write("capture.json", JSON.stringify({
        GEMINI_API_KEY: process.env.GEMINI_API_KEY,
        ROUTERAI_API_KEY: process.env.ROUTERAI_API_KEY,
        POLZA_API_KEY: process.env.POLZA_API_KEY,
        sentinel: "started"
      }));
      console.log(JSON.stringify({id: 1, result: {}}));
      console.log(JSON.stringify({id: 2, result: {data: [{id: "test", displayName: "Test", supportedReasoningEfforts: []}]}}));
      await Bun.sleep(1000);
    `,
    );
    process.chdir(directory);
    expect((await loadModels(process.execPath))?.models[0]?.value).toBe("test");
    expect(await Bun.file(join(directory, "capture.json")).json()).toEqual({ sentinel: "started" });
  } finally {
    process.chdir(oldCwd);
    for (const [index, key] of keys.entries()) {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    }
    await rm(directory, { recursive: true, force: true });
  }
});
