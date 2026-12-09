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

function open(folder: string, origin?: string, format?: "9:16" | "16:9") {
  return api.request("/projects/open", {
    method: "POST",
    headers: { "content-type": "application/json", ...(origin && { origin }) },
    body: JSON.stringify({ folder, format }),
  });
}

test("an empty directory becomes a project with an isolated preview", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-open-"));
  try {
    const response = await open(folder);
    expect(response.status).toBe(200);
    const project = await response.json();
    expect(await readFile(join(folder, "index.html"), "utf8")).toContain(
      'data-width="1080" data-height="1920"',
    );
    const preview = await api.request(project.previewUrl.replace("/api/bestgen", ""));
    expect(preview.status).toBe(200);
    expect(preview.headers.get("Content-Security-Policy")).toContain("sandbox allow-scripts;");
    expect(await preview.text()).toContain("Начальная композиция");
    expect((await open(folder, "null")).status).toBe(403);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("player timing accepts only the local studio and a published revision", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-player-timing-"));
  try {
    const project = await (await open(folder)).json();
    const base = `/preview/${project.projectId}`;
    const origin = process.env.BESTGEN_STUDIO_ORIGIN ?? "http://127.0.0.1:3000";
    const sample = { mode: "html", loadMs: 42 };
    const report = (revision: string, from: string, body: object = sample) =>
      api.request(`${base}/${revision}/player-ready`, {
        method: "POST",
        headers: { origin: from, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

    expect((await report(project.revision, origin)).status).toBe(204);
    expect((await report(project.revision, "https://example.com")).status).toBe(403);
    expect((await report("unknown", origin)).status).toBe(404);
    expect((await report(project.revision, origin, { ...sample, details: "extra" })).status).toBe(
      400,
    );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("a new landscape project keeps its authored dimensions when reopened", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-landscape-"));
  try {
    expect((await open(folder, undefined, "16:9")).status).toBe(200);
    const path = join(folder, "index.html");
    const original = await readFile(path, "utf8");
    expect(original).toContain('data-width="1920" data-height="1080"');
    expect((await open(folder, undefined, "9:16")).status).toBe(200);
    expect(await readFile(path, "utf8")).toBe(original);
  } finally {
    await rm(folder, { force: true, recursive: true });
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

test("project documents are real files and repeated image imports preserve both copies", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-files-"));
  try {
    const project = await (await open(folder)).json();
    for (const name of ["scenario.md", "design.md", "narration.md"]) {
      expect(project.files).toContain(name);
      expect(await readFile(join(folder, name), "utf8")).toBe("");
    }
    await writeFile(join(folder, "scenario.md"), "Мой сценарий");
    for (const [text, name] of [
      ["first", "assets/кадр.png"],
      ["second", "assets/кадр (2).png"],
    ] as const) {
      const form = new FormData();
      form.set("file", new File([text], "кадр.png", { type: "image/png" }));
      const response = await api.request(`/projects/${project.projectId}/images`, {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
        body: form,
      });
      expect(await response.json()).toEqual({ path: name });
    }
    const reopened = await (await open(folder)).json();
    expect(reopened.files).toContain("assets/кадр (2).png");
    expect(await readFile(join(folder, "assets/кадр.png"), "utf8")).toBe("first");
    expect(await readFile(join(folder, "scenario.md"), "utf8")).toBe("Мой сценарий");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("canvas persists text and styles on a heading without an authored ID", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-canvas-"));
  try {
    const project = await (await open(folder)).json();
    const preview = await (
      await api.request(project.previewUrl.replace("/api/bestgen", ""))
    ).text();
    const hfId = /<h1\b[^>]*data-hf-id="([^"]+)"/.exec(preview)?.[1];
    expect(hfId).toBeTruthy();
    const change = () =>
      api.request(`/projects/${project.projectId}/canvas`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          revision: project.revision,
          target: { hfId },
          change: { text: "<Новый кадр>", color: "#ffaa22", fontSize: 82 },
        }),
      });
    expect((await change()).status).toBe(200);
    const source = await readFile(join(folder, "index.html"), "utf8");
    expect(source).toContain("&lt;Новый кадр&gt;");
    expect(source).toContain("color: #ffaa22; font-size: 82px");
    expect((await change()).status).toBe(409);
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
});
