import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../src/api";

test("only the local studio can request the native Windows dialog", async () => {
  for (const origin of [undefined, "null", "https://example.com"]) {
    const response = await api.request("/projects/pick-folder", {
      method: "POST",
      headers: origin ? { origin } : undefined,
    });
    expect(response.status).toBe(403);
  }
});

function open(folder: string, origin?: string) {
  return api.request("/projects/open", {
    method: "POST",
    headers: { "content-type": "application/json", ...(origin && { origin }) },
    body: JSON.stringify({ folder }),
  });
}

test("an empty directory becomes a project with an isolated preview", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-open-"));
  try {
    const response = await open(folder);
    expect(response.status).toBe(200);
    const project = await response.json();
    expect(await readFile(join(folder, "index.html"), "utf8")).toContain("data-composition-id");
    const preview = await api.request(project.previewUrl.replace("/api/bestgen", ""));
    expect(preview.status).toBe(200);
    expect(preview.headers.get("Content-Security-Policy")).toContain("sandbox allow-scripts;");
    expect(await preview.text()).toContain("Начальная композиция");
    expect((await open(folder, "null")).status).toBe(403);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("changing a dependency publishes a new immutable preview revision", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-revision-"));
  try {
    await writeFile(join(folder, "notes.txt"), "Author's notes");
    expect((await open(folder)).status).toBe(409);
    await writeFile(
      join(folder, "index.html"),
      `<!doctype html><html><head><link rel="stylesheet" href="scene.css"></head><body><main data-composition-id="main" data-start="0" data-duration="2" data-width="1280" data-height="720" data-no-timeline>Scene</main></body></html>`,
    );
    const style = join(folder, "scene.css");
    await writeFile(style, "main { color: red; }");
    const before = await (await open(folder)).json();
    await writeFile(style, "main { color: blue; }");
    const after = await (await open(folder)).json();
    expect(after.projectId).toBe(before.projectId);
    expect(after.revision).not.toBe(before.revision);
    for (const [result, color] of [
      [before, "red"],
      [after, "blue"],
    ]) {
      const path = result.previewUrl.replace("/api/bestgen", "");
      expect(await (await api.request(path.replace("index.html", "scene.css"))).text()).toContain(
        color,
      );
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
