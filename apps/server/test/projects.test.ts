import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { api } from "../src/api";
import { tryLockProject } from "../src/features/projects/project.service";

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

test("projects can create, duplicate, and reopen independent video variants", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-variants-"));
  try {
    const root = await (await open(folder)).json();
    const path = `/projects/${root.projectId}/variants`;
    const create = (name: string, mode: "new" | "duplicate", from = path) =>
      api.request(from, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, mode, format: "16:9" }),
      });
    await writeFile(join(root.folder, "scenario.md"), "Исходный сценарий");
    await writeFile(join(root.folder, "sample.txt"), "Исходный материал");
    await writeFile(join(root.folder, ".env"), "TEST_PRIVATE=fixture");
    expect(await (await api.request(path)).json()).toEqual({
      variants: [{ folder: root.folder, name: "Основной" }],
    });

    const response = await create("Короткий", "new");
    expect(response.status).toBe(200);
    const short = await response.json();
    expect(short.variant).toEqual({
      name: "Короткий",
      projectFolder: root.folder,
      projectName: root.name,
    });
    expect(short.projectId).not.toBe(root.projectId);
    expect(await readFile(join(short.folder, "index.html"), "utf8")).toContain(
      'data-width="1920" data-height="1080"',
    );
    expect(await readFile(join(short.folder, "scenario.md"), "utf8")).toBe("");
    await writeFile(join(short.folder, "scenario.md"), "Сценарий короткого варианта");
    await writeFile(join(short.folder, "sample.txt"), "Материал короткого варианта");
    await writeFile(join(short.folder, ".env"), "TEST_PRIVATE=fixture");

    const from = `/projects/${short.projectId}/variants`;
    const copies = await Promise.all([
      create("Копия", "duplicate", from),
      create("Копия", "duplicate", from),
    ]);
    expect(copies.map(({ status }) => status).sort()).toEqual([200, 409]);
    const copy = await copies.find(({ ok }) => ok)!.json();
    expect(copy.projectId).not.toBe(short.projectId);
    expect(await readFile(join(copy.folder, "scenario.md"), "utf8")).toBe(
      "Сценарий короткого варианта",
    );
    expect(await readFile(join(copy.folder, "sample.txt"), "utf8")).toBe(
      "Материал короткого варианта",
    );
    expect(await Bun.file(join(copy.folder, ".env")).exists()).toBe(false);
    expect(await readFile(join(root.folder, "scenario.md"), "utf8")).toBe("Исходный сценарий");
    expect((await (await open(copy.folder)).json()).variant.projectFolder).toBe(root.folder);
    expect(
      (await (await api.request(from)).json()).variants.map(
        (variant: { name: string }) => variant.name,
      ),
    ).toEqual(["Основной", "Копия", "Короткий"]);
    expect((await create("../outside", "new")).status).toBe(400);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("renaming preserves variant identity and deleting archives only the selected variant", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-variant-edit-"));
  try {
    const root = await (await open(folder)).json();
    const variantsPath = `/projects/${root.projectId}/variants`;
    const create = (name: string) =>
      api.request(variantsPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, mode: "new" }),
      });
    const first = await (await create("Первый")).json();
    const other = await (await create("Другой")).json();
    const edit = (id: string, method: "PATCH" | "DELETE", name?: string) =>
      api.request(`/projects/${id}/variant`, {
        method,
        ...(name && {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        }),
      });

    expect((await edit(first.projectId, "PATCH", "Другой")).status).toBe(409);
    expect((await edit(first.projectId, "PATCH", "Переименованный")).status).toBe(200);
    const renamed = await (await open(first.folder)).json();
    expect(renamed).toMatchObject({
      projectId: first.projectId,
      revision: first.revision,
      variant: { name: "Переименованный" },
    });
    expect((await edit(root.projectId, "PATCH", "Оригинал")).status).toBe(200);
    expect((await edit(root.projectId, "DELETE")).status).toBe(409);

    const unlock = tryLockProject(first.projectId);
    try {
      expect((await edit(first.projectId, "DELETE")).status).toBe(409);
    } finally {
      unlock?.();
    }

    await writeFile(join(first.folder, "scenario.md"), "Сохранённый сценарий");
    const removed = await edit(first.projectId, "DELETE");
    expect(removed.status).toBe(200);
    expect(await removed.json()).toMatchObject({
      projectId: root.projectId,
      variant: { name: "Оригинал" },
    });
    expect((await open(first.folder)).status).toBe(404);
    expect((await edit(first.projectId, "DELETE")).status).toBe(404);
    expect((await open(other.folder)).status).toBe(200);
    const archived = join(root.folder, ".bestgen", "deleted-variants", basename(first.folder));
    expect(await readFile(join(archived, "scenario.md"), "utf8")).toBe("Сохранённый сценарий");
    expect((await (await api.request(variantsPath)).json()).variants).toEqual([
      { folder: root.folder, name: "Оригинал" },
      { folder: other.folder, name: "Другой" },
    ]);
    const recreated = await (await create("Переименованный")).json();
    expect(recreated.projectId).not.toBe(first.projectId);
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
