import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  editableScenes,
  parseEditableTimeline,
  updateElementInHtml,
} from "@bestgen/hyperframes/editing";
import {
  applyCompositionMotion,
  readCompositionMotion,
} from "../src/features/compositions/motion/source";
import { projectTemplateComposition } from "../src/features/projects/project-templates";
import { api } from "../src/api";

const json = (method: string, value: object) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(value),
});

test("trimming the start of a media clip writes its new source offset in the authored attribute", () => {
  for (const offsetAttribute of ["data-media-start", "data-playback-start"]) {
    const source = `<!doctype html><html><head><title>Trim</title></head><body><main data-composition-id="main" data-start="0" data-duration="8" data-width="1280" data-height="720" data-no-timeline><audio src="audio.wav" data-start="1" data-duration="4" ${offsetAttribute}="2"></audio></main></body></html>`;
    const clip = parseEditableTimeline(source).elements.find(({ type }) => type === "audio");
    if (!clip) throw new Error("Audio clip not found");
    expect(clip.playbackStart).toBe(2);
    const edited = updateElementInHtml(source, clip.id, {
      startTime: 2,
      duration: 3,
      playbackStart: 3,
    });
    expect(edited).toContain(`${offsetAttribute}="3"`);
    expect(
      parseEditableTimeline(edited).elements.find(({ type }) => type === "audio")?.playbackStart,
    ).toBe(3);
  }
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

test("scene and caption clips can be moved independently and only the caption exposes editable text", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-scene-captions-"));
  try {
    const file = join(folder, "index.html");
    const artwork = '<h1>Маяк</h1><svg><circle r="10" /></svg>';
    await writeFile(
      file,
      `<!doctype html><html><head><title>Маяк</title></head><body>
        <main data-composition-id="main" data-start="0" data-duration="8" data-width="1280" data-height="720" data-no-timeline>
          <div class="clip" id="scene-01" data-bestgen-scene="Берег" data-start="0" data-duration="4" data-track-index="0">${artwork}</div>
          <p class="clip" id="caption-01" data-start="0.5" data-duration="2" data-track-index="1">Привет!</p>
        </main>
      </body></html>`,
    );
    const project = await (await api.request("/projects/open", json("POST", { folder }))).json();
    const path = `/projects/${project.projectId}/timeline`;
    const { elements } = await (await api.request(`${path}/${project.revision}`)).json();
    const [scene, caption] = elements;
    expect(scene).toMatchObject({ type: "scene", name: "Берег", zIndex: 0 });
    expect(scene).not.toHaveProperty("content");
    expect(caption).toMatchObject({ type: "text", content: "Привет!", zIndex: 1 });

    const result = await api.request(
      path,
      json("PUT", {
        revision: project.revision,
        changes: [
          { id: scene.id, startTime: 0.25, duration: 4, content: "Не заменяет разметку сцены" },
          { id: caption.id, startTime: 1.5, duration: 2, content: "Видишь маяк?" },
        ],
      }),
    );
    expect(result.status).toBe(200);
    const updated = await result.json();
    const timeline = await (await api.request(`${path}/${updated.revision}`)).json();
    expect(timeline.elements).toEqual([
      expect.objectContaining({ type: "scene", name: "Берег", startTime: 0.25 }),
      expect.objectContaining({ type: "text", content: "Видишь маяк?", startTime: 1.5 }),
    ]);
    const saved = await readFile(file, "utf8");
    expect(saved.replace(/ data-hf-id="[^"]+"/g, "")).toContain(artwork);
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
});

test("the timeline preserves template markup when editing the time of a scene", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-template-timing-"));
  try {
    const project = await (
      await api.request(
        "/projects/open",
        json("POST", { folder, template: "bold-poster", format: "9:16" }),
      )
    ).json();
    const path = `/projects/${project.projectId}/timeline`;
    const { elements } = await (await api.request(`${path}/${project.revision}`)).json();
    expect(elements).toHaveLength(5);
    const headline = elements.find((element: { zIndex: number }) => element.zIndex === 2);
    expect(headline).toMatchObject({ type: "scene", duration: 6 });
    expect(headline).not.toHaveProperty("content");
    const response = await api.request(
      path,
      json("PUT", {
        revision: project.revision,
        id: headline.id,
        startTime: 0,
        duration: 5,
        content: "Время",
      }),
    );
    expect(response.status).toBe(200);
    const saved = await readFile(join(folder, "index.html"), "utf8");
    expect(saved).toMatch(
      /<h1[^>]*data-duration="5"[^>]*>[\s\S]*?<span[^>]*>Время<\/span>[\s\S]*?<span[^>]*>делать<\/span>[\s\S]*?<span[^>]*>смелее\.<\/span>/,
    );
    const sequence = editableScenes(saved);
    expect(sequence.scenes[0]?.duration).toBe(6);
    const inserted = sequence.edit({ action: "add_scene", duration: 2 });
    expect(editableScenes(inserted).scenes.map((scene) => scene.startTime)).toEqual([0, 6]);
    expect(
      parseEditableTimeline(inserted).elements.find((c) => c.id === headline.id)?.duration,
    ).toBe(5);
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
});

test("editing a caption in a single styled wrapper preserves the wrapper", () => {
  const html =
    '<p class="clip" data-start="0" data-duration="2"><span class="caption">Привет</span></p>';
  const clip = parseEditableTimeline(html).elements[0];
  if (!clip) throw new Error("Caption not found");
  expect(clip).toMatchObject({ type: "text", content: "Привет" });
  expect(updateElementInHtml(html, clip.id, { content: "Привет & пока" })).toMatch(
    /<span[^>]*class="caption"[^>]*>Привет &amp; пока<\/span>/,
  );
});

test("editing a formatted phrase in a caption preserves the surrounding words", () => {
  const html = '<p class="clip" data-start="0" data-duration="2">Привет, <strong>мир</strong>!</p>';
  const clip = parseEditableTimeline(html).elements[0];
  if (!clip) throw new Error("Caption not found");
  expect(clip).toMatchObject({ type: "text", content: "мир" });
  expect(updateElementInHtml(html, clip.id, { content: "друг" })).toMatch(
    />Привет, <strong[^>]*>друг<\/strong>!<\/p>/,
  );
});

test("a semantic clip with an explicit text type remains editable", () => {
  const html =
    '<section class="clip" data-type="text" data-start="0" data-duration="2"><span>Время</span></section>';
  const clip = parseEditableTimeline(html).elements[0];
  if (!clip) throw new Error("Caption not found");
  expect(clip).toMatchObject({ type: "text", content: "Время" });
  expect(updateElementInHtml(html, clip.id, { content: "Темп" })).toMatch(
    /<span[^>]*>Темп<\/span>/,
  );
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

test("the timeline addresses unnamed clips and writes a lane move together with the other timing changes", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-timeline-lanes-"));
  try {
    const file = join(folder, "index.html");
    await writeFile(
      file,
      `<!doctype html><html><head><title>Tracks</title></head><body><main data-composition-id="main" data-start="0" data-duration="4" data-width="1280" data-height="720" data-no-timeline><p class="clip" data-start="0" data-duration="2" data-track-index="1">Первый</p><p class="clip" data-start="0" data-duration="2" data-track-index="90">Второй</p></main></body></html>`,
    );
    const project = await (await api.request("/projects/open", json("POST", { folder }))).json();
    const path = `/projects/${project.projectId}/timeline`;
    const { elements } = await (await api.request(`${path}/${project.revision}`)).json();
    const first = elements.find((entry: { zIndex: number }) => entry.zIndex === 1);
    const second = elements.find((entry: { zIndex: number }) => entry.zIndex === 90);
    expect(first.id).not.toBe(second.id);
    const changes = [
      { id: first.id, startTime: 0.5, duration: 2, trackIndex: 4 },
      { id: second.id, startTime: 0.5, duration: 2 },
    ];
    const result = await api.request(path, json("PUT", { revision: project.revision, changes }));
    expect(result.status).toBe(200);
    const current = await result.json();
    const actual = await (await api.request(`${path}/${current.revision}`)).json();
    expect(
      actual.elements.map((entry: { startTime: number; zIndex: number }) => [
        entry.startTime,
        entry.zIndex,
      ]),
    ).toEqual([
      [0.5, 4],
      [0.5, 90],
    ]);
    expect(
      (await api.request(path, json("PUT", { revision: project.revision, changes }))).status,
    ).toBe(409);
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
});

test("saving the narrator text waits for project publication and checks its version after", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-brief-transaction-"));
  const textFile = join(folder, "narration.md");
  try {
    const { projectId } = await (
      await api.request("/projects/open", json("POST", { folder }))
    ).json();
    const path = `/projects/${projectId}/brief/narration`;
    const initial = await (await api.request(path)).json();
    const transaction = new Database(join(folder, ".bestgen-file-transaction.lock"));
    transaction.run("BEGIN IMMEDIATE");
    let responded = false;
    const save = Promise.resolve(
      api.request(path, json("PUT", { ...initial, text: "Старая правка автора" })),
    ).then((response) => {
      responded = true;
      return response;
    });
    try {
      await Bun.sleep(100);
      expect(responded).toBe(false);
      await writeFile(textFile, "Опубликованная правка");
    } finally {
      transaction.close();
      await save;
    }
    expect((await save).status).toBe(409);
    expect(await readFile(textFile, "utf8")).toBe("Опубликованная правка");
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
});

test("timeline PUT clears the transition when a trim opens a gap", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-transition-"));
  try {
    const source = projectTemplateComposition("lesson-player", "16:9");
    const scenes = editableScenes(source).scenes;
    const id = scenes[0]!.id;
    const html = applyCompositionMotion(source, {
      kind: "transition",
      from: id,
      scene: scenes[1]!.id,
      effect: "crossfade",
    });
    expect(readCompositionMotion(html)).toHaveLength(1);
    await writeFile(join(folder, "index.html"), html);
    const project = await (await api.request("/projects/open", json("POST", { folder }))).json();
    const response = await api.request(
      `/projects/${project.projectId}/timeline`,
      json("PUT", { revision: project.revision, id, startTime: 0, duration: 2 }),
    );
    expect(response.status).toBe(200);
    expect(readCompositionMotion(await readFile(join(folder, "index.html"), "utf8"))).toEqual([]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
