import { expect, test } from "bun:test";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  isSceneOnlyEdit,
  locateEditableScene,
  parseEditableTimeline,
} from "@bestgen/hyperframes/editing";
import { api } from "../src/api";
import { motionCatalog } from "../src/features/compositions/motion/catalog";
import {
  applyCompositionMotion,
  readCompositionMotion,
} from "../src/features/compositions/motion/source";
import { motionChange } from "../src/features/compositions/motion/types";
import {
  projectTemplateCatalog,
  renderProjectTemplate,
} from "../src/features/projects/project-templates";

const source = `<!doctype html><html><body>
<main data-composition-id="main" data-start="0" data-duration="4" data-width="1920" data-height="1080" data-no-timeline>
<section id="intro" class="clip" data-bestgen-scene="Intro" data-start="0" data-duration="2" data-track-index="0"><h1>Intro</h1></section>
<section id="outro" class="clip" data-bestgen-scene="Outro" data-start="2" data-duration="2" data-track-index="0"><h1>Outro</h1></section>
</main></body></html>`;
const [intro, outro] = parseEditableTimeline(source).elements as [
  ReturnType<typeof parseEditableTimeline>["elements"][number],
  ReturnType<typeof parseEditableTimeline>["elements"][number],
];

test("the motion catalog contains ten effects and preserves the authored scene outside the effect", () => {
  const scene = locateEditableScene(source, outro.id)!;
  expect(new Set(motionCatalog.map(({ id }) => id)).size).toBe(10);
  for (const kind of ["preset", "transition"] as const) {
    const effects = motionCatalog.filter((item) => item.kind === kind);
    expect(effects).toHaveLength(5);
    for (const { id } of effects) {
      const change = motionChange.parse({ kind, scene: outro.id, effect: id, from: intro.id });
      const html = applyCompositionMotion(source, change);
      expect(isSceneOnlyEdit(source, html, scene)).toBe(true);
      expect(readCompositionMotion(html)).toEqual([expect.objectContaining(change)]);
      expect(parseEditableTimeline(html)).toEqual(parseEditableTimeline(source));
      expect(applyCompositionMotion(html, change)).toBe(html);
      expect(applyCompositionMotion(html, { ...change, effect: null })).toBe(source);
    }
  }
  const gap = source.replace('data-start="2"', 'data-start="2.1"');
  expect(() =>
    applyCompositionMotion(gap, {
      kind: "transition",
      scene: parseEditableTimeline(gap).elements[1]!.id,
      from: intro.id,
      effect: "crossfade",
    }),
  ).toThrow("без зазора");
});

test("template motion is embedded in standalone HTML in both formats", async () => {
  for (const { id } of projectTemplateCatalog) {
    for (const format of ["9:16", "16:9"] as const) {
      const html = await renderProjectTemplate(id, format, { motion: "rise" });
      expect(readCompositionMotion(html).every(({ effect }) => effect === "rise")).toBe(true);
      expect(readCompositionMotion(html).length).toBeGreaterThan(0);
    }
  }
});

test("motion preview is isolated and saving refuses a stale revision", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-motion-test-"));
  const path = join(folder, "index.html");
  const request = (path: string, input: object) =>
    api.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:3030" },
      body: JSON.stringify(input),
    });
  try {
    await writeFile(path, source);
    const open = await request("/projects/open", { folder });
    expect(open.status).toBe(200);
    const project = await open.json();
    const files = (await readdir(folder)).sort();
    const endpoint = `/projects/${project.projectId}/motion`;
    const input = {
      revision: project.revision,
      change: { kind: "transition", scene: outro.id, from: intro.id, effect: "diagonal-wipe" },
    };
    const draft = await request(endpoint, { ...input, preview: true });
    expect(draft.status).toBe(200);
    const { previewUrl } = await draft.json();
    const preview = await api.request(previewUrl.replace("/api/bestgen", ""));
    expect((await preview.text()).includes("data-bgm-transition")).toBe(true);
    expect(await readFile(path, "utf8")).toBe(source);
    expect((await readdir(folder)).sort()).toEqual(files);
    const committed = await request(endpoint, input);
    expect(committed.status).toBe(200);
    expect(await readFile(path, "utf8")).toContain("diagonal-wipe");
    const lockFile = ".bestgen-file-transaction.lock";
    expect((await readdir(folder)).sort()).toEqual([...files, lockFile].sort());
    expect((await committed.json()).files).not.toContain(lockFile);
    expect((await request(endpoint, input)).status).toBe(409);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
