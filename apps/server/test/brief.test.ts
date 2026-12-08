import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../src/api";

const json = (method: string, value: object) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(value),
});

test("the public timeline persists changes to a parsed clip with a generated HyperFrames ID", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-timeline-"));
  try {
    const file = join(folder, "index.html");
    await writeFile(
      file,
      `<!doctype html><html><head><title>Timeline check</title></head><body><main data-composition-id="main" data-start="0" data-duration="4" data-width="1280" data-height="720" data-no-timeline><p id="visible" class="clip" data-start="0" data-duration="2" data-track-index="0">Клип</p></main></body></html>`,
    );
    const { projectId, revision } = await (
      await api.request("/projects/open", json("POST", { folder }))
    ).json();
    const path = `/projects/${projectId}/timeline`;
    const { elements } = await (await api.request(`${path}/${revision}`)).json();
    const result = await api.request(
      path,
      json("PUT", {
        id: elements[0].id,
        revision,
        startTime: 0.25,
        duration: 1.75,
        content: "<текст>",
      }),
    );
    expect(result.status).toBe(200);
    const source = await readFile(file, "utf8");
    expect(source).toContain('data-start="0.25"');
    expect(source).toContain("&lt;текст&gt;");
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
});

test("the three documents save independently and stale text cannot overwrite an edit", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-brief-"));
  try {
    const response = await api.request("/projects/open", json("POST", { folder }));
    expect(response.status).toBe(200);
    const { projectId } = await response.json();
    for (const [field, filename] of [
      ["scenario", "scenario.md"],
      ["design", "design.md"],
      ["narration", "narration.md"],
    ] as const) {
      const path = `/projects/${projectId}/brief/${field}`;
      const initial = await (await api.request(path)).json();
      expect(initial.text).toBe("");
      const text = `Текст автора: ${field}`;
      expect((await api.request(path, json("PUT", { ...initial, text }))).status).toBe(200);
      expect(
        (await api.request(path, json("PUT", { ...initial, text: "устаревшая правка" }))).status,
      ).toBe(409);
      expect(await readFile(join(folder, filename), "utf8")).toBe(text);
    }
    expect(
      await (
        await api.request("/exports", json("POST", { projectId, revision: "unknown" }))
      ).status,
    ).toBe(404);
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
});
