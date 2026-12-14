import { expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
  utimes,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import {
  compositionSize,
  extractCompositionMetadata,
  insertHtmlBeforeClosing,
  isSceneOnlyEdit,
  locateEditableScene,
  parseEditableTimeline,
} from "@bestgen/hyperframes/editing";
import {
  collectTemplatePosterManifest,
  templatePosterManifestPath,
} from "../../../scripts/template-preview-artifacts";
import { api } from "../src/api";
import { createCollection, putMaterial } from "../src/features/library/library.service";
import {
  projectTemplateCatalog,
  projectTemplateComposition,
  renderProjectTemplate,
} from "../src/features/projects/project-templates";
import { adaptedProjectComposition } from "../src/features/projects/project-templates/adapted";
import { projectFormats } from "../src/features/projects/starter-composition";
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

test("installed Studio refuses runtime and staging paths before creating any files", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-install-"));
  const saved = process.env.BESTGEN_RUNTIME_DIR;
  const runtime = join(folder, "runtime");
  const project = join(runtime, "Мой проект");
  const staging = join(folder, "runtime.installing", "next");
  const alias = join(folder, "alias");
  try {
    await mkdir(project, { recursive: true });
    await mkdir(staging, { recursive: true });
    await symlink(project, alias, process.platform === "win32" ? "junction" : "dir");
    process.env.BESTGEN_RUNTIME_DIR = runtime;
    const library = (folder: string, action: string) =>
      api.request(`/library/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ folder, name: "Коллекция" }),
      });
    for (const path of [runtime, project, staging, alias]) {
      expect((await open(path)).status).toBe(400);
      for (const action of ["open", "create"]) {
        const response = await library(path, action);
        expect(response.ok).toBe(false);
        expect((await response.json()).message).toContain("служебных папок");
      }
    }
    expect(await readdir(project)).toEqual([]);
    expect(await readdir(staging)).toEqual([]);
    const sibling = join(folder, "runtime projects");
    await mkdir(sibling);
    expect((await open(sibling)).status).toBe(200);
    expect((await library(sibling, "create")).status).toBe(200);
  } finally {
    if (saved === undefined) delete process.env.BESTGEN_RUNTIME_DIR;
    else process.env.BESTGEN_RUNTIME_DIR = saved;
    await rm(folder, { recursive: true, force: true });
  }
});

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

test("the template gallery previews the composition saved to a new project", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-template-"));
  const openTemplate = (template: string) =>
    api.request("/projects/open", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ folder, format: "16:9", template }),
    });
  try {
    const catalog = await api.request("/projects/templates");
    expect(await catalog.json()).toMatchObject({
      templates: expect.arrayContaining(
        [{ id: "starter" }, { id: "title" }, { id: "explainer" }, { id: "figures" }].map(
          (template) => expect.objectContaining(template),
        ),
      ),
    });
    const preview = await api.request("/projects/templates/figures/preview?format=16%3A9");
    expect(preview.status).toBe(200);
    expect(preview.headers.get("content-security-policy")).toContain("sandbox allow-scripts;");
    const previewHtml = await preview.text();
    expect(previewHtml).toContain('data-width="1920" data-height="1080"');
    expect(previewHtml).toContain('data-start="6" data-duration="3"');
    expect((await api.request("/projects/templates/figures/preview?format=4%3A3")).status).toBe(
      404,
    );
    expect((await openTemplate("unknown")).status).toBe(400);

    expect((await openTemplate("figures")).status).toBe(200);
    const index = await readFile(join(folder, "index.html"), "utf8");
    expect(index).toContain("12 480");
    expect(previewHtml).toContain(index.slice(0, index.lastIndexOf("</body>")));
    expect((await openTemplate("title")).status).toBe(200);
    expect(await readFile(join(folder, "index.html"), "utf8")).toBe(index);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("adapted templates publish both formats as standalone project HTML", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-adapted-"));
  try {
    const catalog = await (await api.request("/projects/templates")).json();
    const adapted = (
      catalog.templates as {
        id: string;
        duration: number;
        previewUrls: Record<(typeof projectFormats)[number], string>;
      }[]
    ).filter(({ id }) => !["starter", "title", "explainer", "figures"].includes(id));
    expect(adapted.map(({ id }) => id)).toEqual([
      "bold-signal",
      "light-leak-cinema",
      "glitch-title",
      "liquid-hero",
      "editorial-chart",
      "swiss-grid",
      "bold-poster",
      "text-cursor",
      "logo-outro",
      "lesson-player",
    ]);
    for (const { id, duration, previewUrls } of adapted) {
      expect(duration).toBeGreaterThan(0);
      for (const [format, width, height] of [
        ["9:16", 1080, 1920],
        ["16:9", 1920, 1080],
      ] as const) {
        const response = await api.request(previewUrls[format].replace("/api/bestgen", ""));
        expect(response.status).toBe(200);
        const html = await response.text();
        const composition = html.match(/<main\b[^>]*>/i)?.[0];
        expect(composition).toContain(`data-format="${format}"`);
        expect(composition).toContain(`data-width="${width}"`);
        expect(composition).toContain(`data-height="${height}"`);
        if (id === "lesson-player") {
          expect(html).toContain(
            `data-lesson-player-viewport="${format === "9:16" ? "mobile" : "desktop"}"`,
          );
          const lesson = projectTemplateComposition("lesson-player", format);
          expect(lesson.match(/<script\b[^>]*>/gi)).toEqual([
            "<script data-bestgen-controls>",
            "<script data-bestgen-mascot>",
          ]);
          expect(lesson).not.toContain("<iframe");
        } else {
          expect(html).toContain("Apache License");
        }
      }
    }

    const result = await api.request("/projects/open", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ folder, format: "9:16", template: "bold-signal" }),
    });
    expect(result.status).toBe(200);
    const project = await result.json();
    expect(project.files.filter((file: string) => file.endsWith(".html"))).toEqual(["index.html"]);
    const index = await readFile(join(folder, "index.html"), "utf8");
    expect(index).toContain('data-format="9:16"');
    expect(index).toContain("Пора показать главное.");
    expect(index).toContain("Apache License");
    expect(index).not.toContain("<script");
    const spec = await (await api.request("/openapi.json")).json();
    expect(
      spec.paths["/projects/templates/{id}/preview"].get.responses["200"].content,
    ).toHaveProperty("text/html");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("all authored template clips are visible on the timeline in both formats", () => {
  const clipCounts = {
    starter: 2,
    title: 3,
    explainer: 3,
    figures: 3,
    "bold-signal": 3,
    "light-leak-cinema": 2,
    "glitch-title": 3,
    "liquid-hero": 4,
    "editorial-chart": 3,
    "swiss-grid": 4,
    "bold-poster": 5,
    "text-cursor": 4,
    "logo-outro": 3,
    "lesson-player": 2,
  } as const;
  for (const id of Object.keys(clipCounts) as (keyof typeof clipCounts)[]) {
    for (const format of projectFormats) {
      const { elements } = parseEditableTimeline(projectTemplateComposition(id, format));
      expect(elements, `${id} ${format}`).toHaveLength(clipCounts[id]);
    }
  }
});

test("lesson player keeps the shell outside independently editable slide scenes", () => {
  const template = projectTemplateCatalog.find(({ id }) => id === "lesson-player");
  expect(template?.fields.map(({ id }) => id)).toEqual(["topic", "timer"]);
  for (const format of projectFormats) {
    const html = projectTemplateComposition("lesson-player", format);
    const { elements } = parseEditableTimeline(html);
    expect(elements.map(({ name }) => name)).toEqual(["Слайд 1", "Слайд 2"]);
    for (const [i, clip] of elements.entries()) {
      const scene = locateEditableScene(html, clip.id);
      expect(scene?.id).toBe(`slide-${i + 1}`);
      const section = html.match(new RegExp(`<section id="slide-${i + 1}"[^>]*></section>`))?.[0];
      expect(section).toContain(`data-start="${i * 3}" data-duration="3"`);
      const edited = html.replace(
        section!,
        section!.replace("</section>", "<h1>Текст</h1></section>"),
      );
      expect(isSceneOnlyEdit(html, edited, scene!)).toBe(true);
    }
  }
});

test("scene edits are bounded to the selected source element", () => {
  const html = `<!doctype html><html><head></head><body><main data-composition-id="main" data-start="0" data-duration="8" data-width="640" data-height="360" data-no-timeline>
    <div id="intro" class="clip" data-bestgen-scene="Intro" data-start="0" data-duration="4" data-track-index="0"><h1>Intro text</h1></div>
    <div id="outro" class="clip" data-bestgen-scene="Outro" data-start="4" data-duration="4" data-track-index="0"><h1>Outro text</h1></div>
  </main></body></html>`;
  const clip = parseEditableTimeline(html).elements.find(
    (clip) => clip.type === "scene" && clip.name === "Intro",
  );
  expect(clip).toBeDefined();
  const scene = locateEditableScene(html, clip!.id);
  expect(scene).toMatchObject({ name: "Intro", line: 2, id: "intro" });
  expect(isSceneOnlyEdit(html, html.replace("Intro text", "Updated"), scene!)).toBe(true);
  expect(isSceneOnlyEdit(html, html.replace("Outro text", "Updated"), scene!)).toBe(false);
  expect(
    isSceneOnlyEdit(html, html.replace("Intro text</h1>", "Intro text</h1></div><div>"), scene!),
  ).toBe(false);
});

test("template dimensions are independent of attribute order and Swiss Grid carries its notice", () => {
  const html = `<!doctype html><main data-height='1080' data-composition-id="main"
  data-format='16:9' data-duration='7' data-width='1920'></main></html>`;
  const portrait = adaptedProjectComposition(html, "9:16");
  expect(compositionSize(portrait)).toMatchObject({ width: 1080, height: 1920 });
  expect(extractCompositionMetadata(portrait).compositionDuration).toBe(7);
  expect(portrait).toContain('data-format="9:16"');
  expect(projectTemplateComposition("swiss-grid", "9:16")).toContain(
    "Copyright © Hyperframes / heygen-com.",
  );
});

test("notices and runtime markup support uppercase and omitted HTML end tags", () => {
  const html =
    "<!doctype html><HTML><BODY><!-- </body> --><main data-composition-id='main'></main></BODY></HTML>";
  expect(adaptedProjectComposition(html, "16:9")).toMatch(/Apache License[\s\S]*-->\n<\/HTML>/);
  expect(insertHtmlBeforeClosing(html, "body", "<script></script>")).toContain(
    "<script></script></BODY>",
  );
  const implicitBodyEnd = "<!doctype html><html><body><main></main></html>";
  expect(insertHtmlBeforeClosing(implicitBodyEnd, "body", "<script></script>")).toContain(
    "<script></script></html>",
  );
});

test("the template gallery posters match the shipped compositions", async () => {
  const expected = await Bun.file(templatePosterManifestPath).json();
  expect(
    await collectTemplatePosterManifest(),
    "Run bun scripts/update-template-previews.ts",
  ).toEqual(expected);
});

test("lesson timer rejects invalid timestamps and markup", async () => {
  for (const timer of ["12:60", "<b>", "1.5"]) {
    await expect(
      renderProjectTemplate("lesson-player", "16:9", { values: { timer } }),
    ).rejects.toThrow("минуты и секунды");
  }
});

test("all template fields render together in both formats without injecting markup", async () => {
  for (const { id, fields } of projectTemplateCatalog) {
    expect(fields.length, id).toBeGreaterThan(0);
    for (const format of projectFormats) {
      const source = projectTemplateComposition(id, format);
      const defaults = Object.fromEntries(fields.map((field) => [field.id, field.defaultValue]));
      expect(await renderProjectTemplate(id, format, { values: defaults })).toBe(source);
      const values = Object.fromEntries(
        fields.map((field, i) => [
          field.id,
          field.id === "timer"
            ? "-05:00"
            : field.kind === "series"
              ? "Утро\t-2\nВечер\t11"
              : `<правка ${i}>`,
        ]),
      );
      const customized = await renderProjectTemplate(id, format, { values });
      for (const [i, field] of fields.entries()) {
        expect(customized).toContain(
          field.id === "timer"
            ? ">-05:00<"
            : field.kind === "series"
              ? ">Вечер</text>"
              : `&lt;правка ${i}&gt;`,
        );
      }
      expect(customized).not.toContain("<правка ");
      expect(compositionSize(customized)).toMatchObject(
        format === "9:16" ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 },
      );
    }
  }
});

test("configured preview and new project use the same HTML, with data and versioned library logos", async () => {
  const root = await mkdtemp(join(tmpdir(), "bestgen-template-fields-"));
  const chartFolder = join(root, "chart");
  const logoFolder = join(root, "logo");
  const library = join(root, "library");
  await Promise.all([chartFolder, logoFolder, library].map((path) => mkdir(path)));
  const preview = (id: string, templateConfig: object, format = "16:9") =>
    api.request(
      `/projects/templates/${id}/preview?${new URLSearchParams({ format, config: JSON.stringify(templateConfig) })}`,
    );
  const open = (id: string, folder: string, templateConfig: object, format = "16:9") =>
    api.request("/projects/open", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folder, format, template: id, templateConfig }),
    });
  try {
    const invalid = { values: { series: "2025; не число" } };
    expect((await preview("editorial-chart", invalid)).status).toBe(422);
    expect((await open("editorial-chart", chartFolder, invalid)).status).toBe(422);
    expect(await readdir(chartFolder)).toEqual([]);
    const chart = {
      values: { series: "Период;Значение\n2025;8,5\n2026;19", source: "Данные проекта" },
    };
    const previewResponse = await preview("editorial-chart", chart, "9:16");
    expect(previewResponse.status).toBe(200);
    expect(previewResponse.headers.get("cache-control")).toBe("no-store");
    const previewHtml = await previewResponse.text();
    expect((await open("editorial-chart", chartFolder, chart, "9:16")).status).toBe(200);
    const chartHtml = await readFile(join(chartFolder, "index.html"), "utf8");
    expect(previewHtml).toContain(chartHtml.slice(0, chartHtml.lastIndexOf("</body>")));
    expect(chartHtml).toContain(">2026</text>");
    expect(chartHtml).toContain("Данные проекта");
    expect(
      (await open("editorial-chart", chartFolder, { values: { source: "Другая подпись" } })).status,
    ).toBe(200);
    expect(await readFile(join(chartFolder, "index.html"), "utf8")).toBe(chartHtml);

    const collection = await createCollection(library, "Логотипы");
    const logoBytes = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><circle r="6" cx="6" cy="6"/></svg>',
    );
    const asset = await putMaterial(library, collection.id, "mark.svg", "image", logoBytes);
    const logo = {
      folder: library,
      collectionId: collection.id,
      assetId: asset.id,
      version: asset.version,
    };
    const packaged = await preview("logo-outro", { logo });
    expect(packaged.status).toBe(200);
    const image = `data:image/svg+xml;base64,${logoBytes.toString("base64")}`;
    expect(await packaged.text()).toContain(image);
    await putMaterial(library, collection.id, "mark.svg", "image", Buffer.from("<svg/>"), asset.id);
    expect((await open("logo-outro", logoFolder, { logo })).status).toBe(422);
    expect(await readdir(logoFolder)).toEqual([]);
    const savedFolder = join(root, "standalone");
    await mkdir(savedFolder);
    const standalone = await putMaterial(
      library,
      collection.id,
      "original.svg",
      "image",
      logoBytes,
    );
    expect(
      (await open("logo-outro", savedFolder, { logo: { ...logo, assetId: standalone.id } })).status,
    ).toBe(200);
    expect(await readFile(join(savedFolder, "index.html"), "utf8")).toContain(image);
    expect((await readdir(savedFolder)).sort()).toEqual([
      "design.md",
      "index.html",
      "narration.md",
      "scenario.md",
    ]);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test("new variants use the configured template and clean up invalid attempts", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-variant-template-"));
  try {
    const root = await (await open(folder)).json();
    const path = `/projects/${root.projectId}/variants`;
    const create = (series: string) =>
      api.request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Отчёт",
          mode: "new",
          format: "16:9",
          template: "editorial-chart",
          templateConfig: { values: { series, source: "Данные варианта" } },
        }),
      });
    expect((await create("2025; не число")).status).toBe(422);
    expect((await (await api.request(path)).json()).variants).toHaveLength(1);
    const response = await create("Период;Значение\n2025;8,5\n2026;19");
    expect(response.status).toBe(200);
    const variant = await response.json();
    const html = await readFile(join(variant.folder, "index.html"), "utf8");
    expect(html).toContain("Данные варианта");
    expect(html).toContain(">2026</text>");
    expect((await (await api.request(path)).json()).variants[1].format).toBe("16:9");
    expect(await readFile(join(root.folder, "index.html"), "utf8")).not.toContain(
      "Данные варианта",
    );
  } finally {
    await rm(folder, { force: true, recursive: true });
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
      variants: [{ folder: root.folder, name: "Основной", format: "9:16" }],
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
      { folder: root.folder, name: "Оригинал", format: "9:16" },
      { folder: other.folder, name: "Другой", format: "9:16" },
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
    const origin = process.env.BESTGEN_STUDIO_ORIGIN ?? "http://127.0.0.1:3030";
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

test("automatic refresh never creates a starter composition or missing briefs", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-refresh-"));
  try {
    const refresh = () =>
      api.request("/projects/open", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ folder, refreshOnly: true }),
      });
    expect((await refresh()).status).toBe(409);
    expect(await readdir(folder)).toEqual([]);
    await writeFile(join(folder, "index.html"), projectTemplateComposition("title", "16:9"));
    expect((await refresh()).status).toBe(200);
    expect(await readdir(folder)).toEqual(["index.html"]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("canvas preview skips static volume scans but keeps scripted audio automation", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-canvas-audio-"));
  try {
    await writeFile(
      join(folder, "voice.wav"),
      Buffer.from("UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACAgA==", "base64"),
    );
    const preview = async (script: string, marker: string) => {
      const source = `<!doctype html><html><head></head><body>
        <main data-composition-id="main" data-start="0" data-duration="2" data-width="1280" data-height="720">
          <canvas ${marker}></canvas>
          <audio id="voice" src="./voice.wav" data-volume="1" data-start="0" data-duration="2"></audio>
        </main><script>window.__timelines = { main: { duration: () => 2, seek(t) { ${script} } } };</script></body></html>`;
      await writeFile(join(folder, "index.html"), source);
      const project = await (await open(folder)).json();
      expect(await readFile(join(folder, "index.html"), "utf8")).toBe(source);
      expect(project).not.toHaveProperty("videoPreviewUrl");
      const path = project.previewUrl.replace("/api/bestgen", "");
      expect(
        (await api.request(path.replace("index.html", ".bestgen-preview.webm?status=1"))).status,
      ).toBe(404);
      return (await api.request(path)).text();
    };
    const skip = "window.__HF_RENDER_CAPTURE_MODE=true;";
    for (const marker of ["", "data-bestgen-video-preview"]) {
      expect(await preview("", marker)).toContain(skip);
      expect(await preview('document.querySelector("audio").volume = 0.5', marker)).not.toContain(
        skip,
      );
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("reopening a variant tracks external edits, additions and deletions without changing old snapshots", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-input-cache-"));
  try {
    const load = async () => (await open(folder)).json();
    const initial = await load();
    const file = join(folder, "data.txt");
    const time = new Date("2020-01-01");
    await writeFile(file, "first");
    await utimes(file, time, time);
    const first = await load();
    expect(first.revision).not.toBe(initial.revision);
    expect((await load()).revision).toBe(first.revision);
    await writeFile(join(folder, "scenario.md"), "edited");
    const edited = await load();
    expect(edited.revision).not.toBe(first.revision);
    await writeFile(file, "other");
    await utimes(file, time, time);
    const changed = await load();
    expect(changed.revision).not.toBe(edited.revision);
    for (const [result, value] of [
      [first, "first"],
      [edited, "first"],
      [changed, "other"],
    ]) {
      const path = result.previewUrl.replace("/api/bestgen", "").replace("index.html", "data.txt");
      expect(await (await api.request(path)).text()).toBe(value);
    }
    await rm(file);
    expect((await load()).files).not.toContain("data.txt");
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
      expect((await api.request(path)).headers.get("Cache-Control")).toBe("no-store");
      const styleResponse = await api.request(path.replace("index.html", "scene.css"));
      expect(styleResponse.headers.get("Cache-Control")).toContain("immutable");
      expect(await styleResponse.text()).toContain(color);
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
        headers: { origin: "http://localhost:3030" },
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
