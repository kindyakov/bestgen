import { expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  editableScenes,
  locateEditableScene,
  narrationCueEvents,
  parseEditableTimeline,
  updateElementInHtml,
  withMascotLevels,
  withNarration,
} from "@bestgen/hyperframes/editing";
import { startAgentMotion } from "../src/features/agent-turns/motion/agent-motion";
import {
  applyCompositionMotion,
  readCompositionMotion,
} from "../src/features/compositions/motion/source";
import {
  projectTemplateComposition,
  projectTemplateIds,
} from "../src/features/projects/project-templates";
import { projectFormats } from "../src/features/projects/starter-composition";

for (const template of projectTemplateIds) {
  for (const format of projectFormats) {
    test(`scene sequence: ${template} ${format}`, () => {
      const html = projectTemplateComposition(template, format);
      const original = editableScenes(html);
      const voiced = editableScenes(withNarration(html, "voice.wav", 7.234567));
      voiced.validate();
      expect(voiced.scenes.map((s) => s.id)).toEqual(original.scenes.map((s) => s.id));
      const legacy = html.replace(
        / data-bestgen-(?:group|scene-start|scene-duration)="[^"]+"/g,
        "",
      );
      if (legacy !== html) {
        const old = editableScenes(legacy);
        expect(old.scenes.map((s) => s.layers.length)).toEqual(
          original.scenes.map((s) => s.layers.length),
        );
        const migrated = old.edit({
          action: "set_scene_duration",
          scene: old.scenes[0]!.id,
          duration: 1,
        });
        expect(migrated).toContain("data-bestgen-group=");
        expect(
          parseEditableTimeline(migrated)
            .elements.filter((c) => c.startTime === 0)
            .map((c) => c.duration),
        ).toEqual(old.scenes[0]!.layers.map(() => 1));
      }
      const first = original.scenes[0]!;
      const ids = original.scenes.map((s) => s.id);
      expect(original.scenes.flatMap((s) => s.layers).length).toBe(
        parseEditableTimeline(html).elements.length,
      );
      const added = original.edit({
        action: "add_scene",
        after: first.id,
        duration: 1.25,
        name: 'A "quote" <b>',
      });
      const next = editableScenes(added);
      expect(next.duration).toBe(original.duration + 1.25);
      expect(next.scenes.map((s) => s.id)).toEqual([first.id, next.scenes[1]!.id, ...ids.slice(1)]);
      const inserted = next.scenes[1]!;
      expect(inserted.name).toBe('A "quote" <b>');
      expect(inserted.startTime).toBe(first.duration);
      expect(locateEditableScene(added, inserted.id)).toBeDefined();
      if (template === "lesson-player") {
        expect(added.match(/class="clip lesson-slide"/g)).toHaveLength(3);
        const position = added.indexOf(`data-hf-id="${inserted.id}"`);
        expect(added.indexOf('id="slide-1"')).toBeLessThan(position);
        expect(position).toBeLessThan(added.indexOf('id="slide-2"'));
      }
      const resized = editableScenes(
        next.edit({ action: "set_scene_duration", scene: first.id, duration: 5.75 }),
      );
      expect(resized.scenes[0]).toMatchObject({ duration: 5.75, layers: first.layers });
      expect(resized.scenes[1]?.startTime).toBe(5.75);
      const removed = editableScenes(resized.edit({ action: "remove_scene", scene: first.id }));
      expect(removed.scenes[0]).toMatchObject({ id: inserted.id, startTime: 0, duration: 1.25 });
      expect(removed.duration).toBe(original.duration - first.duration + 1.25);
      expect(removed.scenes.slice(1).map((s) => s.id)).toEqual(ids.slice(1));
    });
  }
}

for (const template of ["starter", "title", "bold-poster"] as const) {
  test(`${template}: a caption on a separate track survives deletion of the coincident scene`, () => {
    const base = projectTemplateComposition(template, "16:9");
    const original = editableScenes(base);
    const htmlWithTwo =
      original.scenes.length === 1 ? original.edit({ action: "add_scene", duration: 6 }) : base;
    const caption = `<p class="clip" id="caption-1" data-start="0" data-duration="${original.scenes[0]!.duration}" data-track-index="${template === "bold-poster" ? 5 : 1}">Подпись</p>`;
    const html = htmlWithTwo.replace("</main>", caption + "</main>");
    const sequence = editableScenes(html);
    expect(sequence.scenes[0]?.layers).toHaveLength(original.scenes[0]!.layers.length);
    expect(sequence.edit({ action: "remove_scene", scene: sequence.scenes[0]!.id })).toContain(
      caption,
    );
  });
}

for (const format of projectFormats) {
  test(`lesson-player ${format}: nested timings follow the owning slide`, () => {
    const child =
      '<div><p class="clip" data-start="3.5" data-duration="1" data-track-index="4">Текст</p></div>';
    const source = projectTemplateComposition("lesson-player", format).replace(
      /(<section id="slide-2"[^>]*>)/,
      "$1" + child,
    );
    const seq = editableScenes(source);
    const first = seq.scenes[0]!.id;
    const second = seq.scenes[1]!.id;
    const resized = seq.edit({ action: "set_scene_duration", scene: first, duration: 6 });
    const text = (html: string) =>
      parseEditableTimeline(html).elements.find((c) => c.type === "text" && c.content === "Текст");
    const id = text(source)!.id;
    const moved = updateElementInHtml(source, second, { startTime: 3.25, duration: 2.75 });
    expect(text(moved)).toMatchObject({ id, startTime: 3.75, duration: 1 });
    const batched = updateElementInHtml(
      source,
      second,
      { startTime: 3.25, duration: 2.75 },
      new Set([second, id]),
    );
    expect(text(batched)?.startTime).toBe(3.5);
    expect(text(resized)).toMatchObject({ id, startTime: 6.5, duration: 1 });
    expect(text(seq.edit({ action: "add_scene", after: first, duration: 1 }))).toMatchObject({
      id,
      startTime: 4.5,
    });
    expect(text(seq.edit({ action: "remove_scene", scene: first }))).toMatchObject({
      id,
      startTime: 0.5,
    });
    expect(text(seq.edit({ action: "remove_scene", scene: second }))).toBeUndefined();
    expect(() => seq.edit({ action: "set_scene_duration", scene: second, duration: 1 })).toThrow(
      "вложенный",
    );
    expect(source).toContain("#lesson :not(.lesson-slide, .lesson-slide *, .bm-fx *)");
  });
}

test("rich subtitles and sidebars stay independent even when shown over a scene", () => {
  const overlays =
    '<aside class="clip" data-start="0" data-duration="3" data-track-index="7">Плашка</aside><p class="clip" data-start="0" data-duration="3" data-track-index="8"><span>Раз</span><span>Два</span></p>';
  const html = projectTemplateComposition("title", "16:9").replace("</main>", overlays + "</main>");
  const seq = editableScenes(html);
  expect(seq.scenes).toHaveLength(3);
  const added = seq.edit({ action: "add_scene", after: "first", duration: 2 });
  expect(added).toContain(overlays);
  expect(editableScenes(added).scenes.map((s) => s.startTime)).toEqual([0, 2, 5, 8]);
  expect(seq.edit({ action: "remove_scene", scene: seq.scenes[0]!.id })).toContain(overlays);
});

for (const legacy of [true, false]) {
  test(`edited poster tracks preserve offsets and independent durations (legacy=${legacy})`, () => {
    const source = projectTemplateComposition("bold-poster", "16:9");
    const original = legacy
      ? source.replace(/ data-bestgen-(?:group|scene-start|scene-duration)="[^"]+"/g, "")
      : source;
    const html = updateElementInHtml(
      updateElementInHtml(original, "top", { duration: 5 }),
      "number",
      { startTime: 2, duration: 3 },
    );
    const seq = editableScenes(html);
    const scene = seq.scenes[0]!;
    expect(scene).toMatchObject({ startTime: 0, duration: 6 });
    expect(scene.clips[1]).toMatchObject({ offset: 2, duration: 3 });
    const shifted = editableScenes(seq.edit({ action: "add_scene", after: "first", duration: 4 }));
    const resized = shifted.edit({ action: "set_scene_duration", scene: scene.id, duration: 8 });
    const current = editableScenes(resized);
    current.validate();
    expect(current.scenes[1]).toMatchObject({ id: scene.id, startTime: 4, duration: 8 });
    const clips = parseEditableTimeline(resized).elements;
    expect(clips.find((c) => c.id === scene.layers[1])).toMatchObject({
      startTime: 6,
      duration: 3,
    });
    expect(clips.find((c) => c.id === scene.layers[0])).toMatchObject({
      startTime: 4,
      duration: 5,
    });
    expect(clips.find((c) => c.id === scene.layers[2])).toMatchObject({
      startTime: 4,
      duration: 8,
    });
    expect(() =>
      current.edit({ action: "set_scene_duration", scene: scene.id, duration: 4 }),
    ).toThrow("границы сцены");
    const restored = current.edit({ action: "remove_scene", scene: current.scenes[0]!.id });
    expect(
      parseEditableTimeline(restored).elements.find((c) => c.id === scene.layers[1]),
    ).toMatchObject({ startTime: 2, duration: 3 });
  });
}

test("an explicit scene can have leading and trailing space around every clip", () => {
  const html = `<main data-composition-id="main" data-start="0" data-duration="10"><p id="one" class="clip" data-bestgen-group="first" data-bestgen-scene-start="0" data-bestgen-scene-duration="10" data-start="1" data-duration="2" data-track-index="1">A</p><p id="two" class="clip" data-bestgen-group="first" data-start="4" data-duration="2" data-track-index="2">B</p></main>`;
  const seq = editableScenes(html);
  expect(seq.scenes[0]).toMatchObject({ startTime: 0, duration: 10 });
  const resized = seq.edit({ action: "set_scene_duration", scene: seq.scenes[0]!.id, duration: 7 });
  expect(parseEditableTimeline(resized).elements.map((c) => [c.startTime, c.duration])).toEqual([
    [1, 2],
    [4, 2],
  ]);
  expect(editableScenes(resized).scenes[0]?.duration).toBe(7);
});

test("narration cues move group boundaries along with the full-length clips", () => {
  const source = projectTemplateComposition("starter", "16:9").replace(
    'data-bestgen-group="starter-2"',
    'data-bestgen-group="starter-2" data-bestgen-cue="next"',
  );
  const timed = editableScenes(
    withNarration(source, "voice.wav", 12, { cueStarts: new Map([["next", 5]]) }),
  );
  timed.validate();
  expect(timed.scenes.map((s) => [s.startTime, s.duration, s.clips[0]?.duration])).toEqual([
    [0, 5, 5],
    [5, 7, 7],
  ]);
});

test("the next slide's cue changes every full poster layer like a scene resize", () => {
  const original = editableScenes(projectTemplateComposition("bold-poster", "16:9"));
  const source = original
    .edit({ action: "add_scene", duration: 2 })
    .replace('<section id="scene-', '<section data-bestgen-cue="next" id="scene-');
  const sequence = editableScenes(source);
  for (const duration of [5, 7]) {
    const updated = editableScenes(
      withNarration(source, "voice.wav", 8, { cueStarts: new Map([["next", duration]]) }),
    );
    updated.validate();
    const resized = editableScenes(
      sequence.edit({ action: "set_scene_duration", scene: sequence.scenes[0]!.id, duration }),
    );
    expect(updated.scenes[0]!.clips).toEqual(resized.scenes[0]!.clips);
    expect(updated.scenes[1]!.startTime).toBe(duration);
  }
});

test("mascot cues follow retakes without creating captions or moving slides", () => {
  const source = projectTemplateComposition("lesson-player", "16:9").replace(
    "</main>",
    '<div hidden data-mascot-state="thinking" data-bestgen-cue="question" data-duration="1.25"></div></main>',
  );
  expect(narrationCueEvents(source).map((event) => event.phrase)).toEqual(["question"]);
  let html = source;
  for (const start of [1, 3.5]) {
    html = withNarration(html, "voice.wav", 6, { cueStarts: new Map([["question", start]]) });
    expect(html).toContain(
      `data-bestgen-cue="question" data-duration="1.25" data-start="${start}"`,
    );
    expect(parseEditableTimeline(html).elements.map((clip) => clip.type)).toEqual([
      "scene",
      "scene",
      "audio",
    ]);
    expect(editableScenes(html).scenes.map((scene) => scene.startTime)).toEqual([0, 3]);
  }
});

test("lesson actions and subtitles follow speech and lose stale positions after replacing audio", () => {
  const source = projectTemplateComposition("lesson-player", "16:9").replace(
    "</main>",
    '<div hidden data-lesson-action="chat" data-bestgen-cue="question"></div><div hidden data-lesson-caption="Ответ" data-duration="1" data-bestgen-cue="answer"></div><div data-hidden><div hidden data-lesson-action="send" data-bestgen-cue="ignored"></div></div></main>',
  );
  expect(narrationCueEvents(source).map((e) => e.phrase)).toEqual(["question", "answer"]);
  const timed = withNarration(source, "voice.wav", 6, {
    cueStarts: new Map([
      ["question", 1],
      ["answer", 3],
    ]),
    words: [{ word: "Ответ", start: 3, end: 4 }],
  });
  expect(timed.includes('data-bestgen-cue="question" data-start="1"')).toBe(true);
  expect(timed.includes('data-bestgen-cue="answer" data-start="3"')).toBe(true);
  expect(timed.includes('data-bestgen-words="[[3,4,&quot;Ответ&quot;]]"')).toBe(true);
  const replaced = withNarration(timed, "next.wav", 6);
  expect(/data-bestgen-cue="(question|answer)" data-start=/.test(replaced)).toBe(false);
  expect(replaced.includes("data-bestgen-words=")).toBe(false);
  expect(() =>
    narrationCueEvents(source.replace('data-lesson-action="chat"', 'data-lesson-action="bad"')),
  ).toThrow("Неизвестное действие");
  expect(() =>
    narrationCueEvents(
      source.replace('data-lesson-action="chat"', 'class="clip" data-lesson-action="chat"'),
    ),
  ).toThrow("отдельный");
});

test("mascot levels are reused for repeated lines and replaced with the audio source", async () => {
  const html =
    '<script data-bestgen-mascot></script><main><audio src="./line.wav"></audio><audio src="line.wav"></audio><audio src="music.wav"></audio></main>';
  const reads: string[] = [];
  const load = async (file: string) => {
    reads.push(file);
    if (file === "line.wav") return "AAE=";
    if (file === "other.wav") return "AgM=";
  };
  const once = await withMascotLevels(html, load);
  expect(reads).toEqual(["line.wav", "music.wav"]);
  expect(once.match(/data-bestgen-levels="line.wav\|AAE="/g)).toHaveLength(2);
  expect(await withMascotLevels(once, load)).toBe(once);
  const changed = await withMascotLevels(once.replace("./line.wav", "other.wav"), load);
  expect(changed).toContain('src="other.wav" data-bestgen-levels="other.wav|AgM="');
  expect(changed).toContain('<audio src="music.wav"></audio>');
});

test("track zero never makes an independent caption part of a scene", () => {
  const caption =
    '<p class="clip" id="caption" data-start="0" data-duration="3" data-track-index="0">Подпись</p>';
  const html = projectTemplateComposition("title", "16:9")
    .replaceAll('data-track-index="0"', 'data-track-index="1"')
    .replace("</main>", caption + "</main>");
  const seq = editableScenes(html);
  expect(seq.scenes[0]?.layers).toHaveLength(1);
  expect(seq.edit({ action: "remove_scene", scene: seq.scenes[0]!.id })).toContain(caption);
});

test("coincident independent scenes are never merged by time", () => {
  const html = projectTemplateComposition("title", "16:9").replace(
    'data-start="3"',
    'data-start="0"',
  );
  const seq = editableScenes(html);
  expect(seq.scenes).toHaveLength(3);
  expect(() => seq.edit({ action: "remove_scene", scene: seq.scenes[0]!.id })).toThrow(
    "пересекаются",
  );
});

test("nested effects and media retain their timeline IDs after inserting a sibling", () => {
  const source = projectTemplateComposition("lesson-player", "16:9").replace(
    /(<section id="slide-2"[^>]*>)/,
    '$1<div class="clip" data-bestgen-scene="Nested" data-start="3.5" data-duration="1" data-track-index="4"></div><video class="clip" src="clip.mp4" data-start="3" data-duration="2" data-track-index="5"></video>',
  );
  const clips = parseEditableTimeline(source).elements;
  const scene = clips.find((c) => c.name === "Nested")!.id;
  const video = clips.find((c) => c.type === "video")!.id;
  const seq = editableScenes(
    applyCompositionMotion(source, { kind: "preset", scene, effect: "stagger" }),
  );
  const updated = seq.edit({ action: "add_scene", after: seq.scenes[0]!.id, duration: 2 });
  const current = parseEditableTimeline(updated).elements;
  expect(current.find((c) => c.name === "Nested")).toMatchObject({ id: scene, startTime: 5.5 });
  expect(current.find((c) => c.type === "video")).toMatchObject({ id: video, startTime: 5 });
  expect(
    readCompositionMotion(applyCompositionMotion(updated, { kind: "preset", scene, effect: null })),
  ).toEqual([]);
});

test("explicit composition hosts shift on the main clock while their children stay local", () => {
  const html = projectTemplateComposition("lesson-player", "16:9").replace(
    /(<section id="slide-2"[^>]*)(>)/,
    '$1 data-composition-id="sub"$2<p class="clip" data-start="0.5" data-duration="1">Local</p>',
  );
  const seq = editableScenes(html);
  expect(seq.scenes).toHaveLength(2);
  expect(updateElementInHtml(html, seq.scenes[1]!.id, { startTime: 3.5, duration: 2.5 })).toContain(
    'data-start="0.5" data-duration="1"',
  );
  const updated = seq.edit({ action: "add_scene", after: seq.scenes[0]!.id, duration: 2 });
  expect(editableScenes(updated).scenes.map((s) => s.startTime)).toEqual([0, 3, 5]);
  expect(updated).toContain('data-start="0.5" data-duration="1"');
  expect(() =>
    seq.edit({ action: "set_scene_duration", scene: seq.scenes[1]!.id, duration: 1 }),
  ).toThrow("вложенный");
  expect(
    editableScenes(
      seq.edit({ action: "set_scene_duration", scene: seq.scenes[1]!.id, duration: 1.5 }),
    ).scenes[1]?.duration,
  ).toBe(1.5);
});

test("a deleted scene ID cannot edit a replacement", () => {
  const seq = editableScenes(projectTemplateComposition("title", "16:9"));
  const added = editableScenes(seq.edit({ action: "add_scene", duration: 2 }));
  const stale = added.scenes.at(-1)!.id;
  const removed = editableScenes(added.edit({ action: "remove_scene", scene: stale }));
  const replaced = editableScenes(removed.edit({ action: "add_scene", duration: 2 }));
  expect(replaced.scenes.at(-1)?.id).not.toBe(stale);
  expect(() => replaced.edit({ action: "remove_scene", scene: stale })).toThrow("не найдена");
});

test("scene edits keep independent audio intact and reject truncation", () => {
  const audio =
    '<audio class="clip" id="bestgen-narration" data-start="0" data-duration="9" data-track-index="8" src="voice.wav"></audio>';
  const html = projectTemplateComposition("title", "16:9").replace("</main>", audio + "</main>");
  const sequence = editableScenes(html);
  expect(sequence.edit({ action: "add_scene", duration: 2 })).toContain(audio);
  expect(() => sequence.edit({ action: "remove_scene", scene: sequence.scenes[0]!.id })).toThrow(
    "обрежет",
  );
});

test("a one-shot poster needs a replacement before its last scene can be removed", () => {
  const sequence = editableScenes(projectTemplateComposition("bold-poster", "16:9"));
  expect(sequence.scenes).toHaveLength(1);
  expect(() => sequence.edit({ action: "remove_scene", scene: sequence.scenes[0]!.id })).toThrow(
    "единственную",
  );
});

test("agent helper executes all four commands and rejects invalid or scoped edits", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-scenes-"));
  const file = join(folder, "index.html");
  const original = projectTemplateComposition("title", "16:9");
  await writeFile(file, original);
  const bridge = await startAgentMotion(folder, "commands");
  async function run(helper: string, ...args: string[]) {
    const child = Bun.spawn([process.execPath, helper, ...args], {
      cwd: folder,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    if (!out) throw new Error(err || "Нет ответа от команды");
    const result = JSON.parse(out);
    expect(await child.exited).toBe(result.error ? 1 : 0);
    return result;
  }
  try {
    const { scenes } = await run(bridge.helper, "list_scenes");
    expect(await readFile(file, "utf8")).toBe(original);
    expect(await run(bridge.helper, "add_scene", "0")).toHaveProperty("error");
    expect(await run(bridge.helper, "set_scene_duration", scenes[0].id, "1e21")).toHaveProperty(
      "error",
    );
    expect(() => editableScenes(original).edit({ action: "add_scene", duration: 1e21 })).toThrow(
      "границы",
    );
    expect(await run(bridge.helper, "remove_scene", "missing")).toHaveProperty("error");
    expect(await readFile(file, "utf8")).toBe(original);
    // Simulate a helper that submitted an insert but exited before reading the reply.
    const request = { action: "add_scene", duration: 2, after: "first", name: "Начало" };
    const operationId = randomUUID();
    const directory = join(folder, dirname(bridge.helper));
    const key = createHash("sha256").update(JSON.stringify(request)).digest("hex");
    await writeFile(join(directory, key + ".unconfirmed"), operationId);
    await writeFile(
      join(directory, operationId + ".request.json"),
      JSON.stringify({ ...request, operationId }),
    );
    const response = join(directory, operationId + ".response.json");
    for (let i = 0; i < 100 && !(await Bun.file(response).exists()); i++) await Bun.sleep(25);
    expect(JSON.parse(await readFile(response, "utf8"))).toMatchObject({ duration: 11 });
    await rm(response);
    const committed = await readFile(file, "utf8");
    const added = await run(bridge.helper, "add_scene", "2", "first", "Начало");
    expect(added).toMatchObject({ replayed: true, duration: 11 });
    expect(await readFile(file, "utf8")).toBe(committed);
    expect(added.scenes[0]).toMatchObject({ name: "Начало", startTime: 0 });
    expect(added.scenes[1].id).toBe(scenes[0].id);
    const id = added.scenes[0].id;
    expect(await run(bridge.helper, "set_scene_duration", id, "1.5")).toMatchObject({
      duration: 10.5,
    });
    await run(bridge.helper, "apply", "preset", scenes[0].id, "rise");
    await run(bridge.helper, "apply", "transition", scenes[0].id, id, "crossfade");
    expect(readCompositionMotion(await readFile(file, "utf8"))).toHaveLength(2);
    expect(await run(bridge.helper, "remove_scene", id)).toMatchObject({ duration: 9 });
    const before = await readFile(file, "utf8");
    expect(readCompositionMotion(before)).toMatchObject([{ kind: "preset", scene: scenes[0].id }]);
    for (const i of [1, 2])
      await run(bridge.helper, "apply", "transition", scenes[i].id, scenes[i - 1].id, "crossfade");
    expect(readCompositionMotion(await readFile(file, "utf8"))).toHaveLength(3);
    await run(bridge.helper, "add_scene", "2", scenes[0].id);
    const inserted = await readFile(file, "utf8");
    expect(readCompositionMotion(inserted)).toMatchObject([
      { kind: "preset", scene: scenes[0].id },
      { kind: "transition", scene: scenes[2].id },
    ]);
    const scoped = await startAgentMotion(folder, "scoped", scenes[0].id);
    try {
      expect(await run(scoped.helper, "remove_scene", scenes[0].id)).toHaveProperty("error");
      expect(await readFile(file, "utf8")).toBe(inserted);
    } finally {
      await scoped.close();
    }
    const separate = await run(bridge.helper, "add_scene", "2", "first", "Начало");
    expect(separate.scenes[0].id).not.toBe(id);
    expect(separate.duration).toBe(13);
  } finally {
    await bridge.close();
    await rm(folder, { recursive: true, force: true });
  }
}, 15000);

test("a cue on a simultaneous layer never moves its group's boundaries", () => {
  const html =
    '<main data-composition-id="main" data-start="0" data-duration="6"><p class="clip" data-bestgen-group="g" data-bestgen-scene-start="0" data-bestgen-scene-duration="6" data-start="0" data-duration="6" data-track-index="0">Background</p><p class="clip" data-bestgen-group="g" data-start="0" data-duration="2" data-track-index="1" data-bestgen-cue="formula">Formula</p></main>';
  const seq = editableScenes(
    withNarration(html, "voice.wav", 6, { cueStarts: new Map([["formula", 1]]) }),
  );
  seq.validate();
  expect(seq.scenes[0]).toMatchObject({ startTime: 0, duration: 6 });
  expect(seq.scenes[0]!.clips.map((c) => c.offset)).toEqual([0, 1]);
});

test("narration and manual moves preserve nested offsets and local clocks", () => {
  const html = projectTemplateComposition("lesson-player", "16:9").replace(
    /(<section id="slide-1"[^>]*)(>)/,
    '$1 data-bestgen-cue="intro"$2<p class="clip" data-start="0.25" data-duration="1" data-track-index="1">Caption</p><div data-composition-id="sub" data-start="1" data-duration="1" data-track-index="2"><p data-start="0.1" data-duration="0.5">Local</p></div>',
  );
  const cueStarts = new Map([["intro", 0.5]]);
  const timed = withNarration(html, "voice.wav", 6, { cueStarts });
  const initial = editableScenes(html).scenes[0]!;
  for (const result of [
    timed,
    updateElementInHtml(html, initial.id, { startTime: 0.5, duration: 2.5 }),
  ]) {
    const seq = editableScenes(result);
    seq.validate();
    expect(seq.scenes[0]!.clips.map((c) => c.offset)).toEqual([0, 0.25, 1, 0.1]);
  }
  expect(() =>
    withNarration(
      html.replace('data-start="0.25"', 'data-bestgen-pinned data-start="0.25"'),
      "voice.wav",
      6,
      { cueStarts },
    ),
  ).toThrow("родителя");
});

test("a complete legacy section sequence is pinned on insertion or manual trimming", () => {
  const html =
    '<main data-composition-id="main" data-start="0" data-duration="6"><section class="clip" id="opening" data-start="0" data-duration="3" data-track-index="0">One</section><section class="clip" id="closing" data-start="3" data-duration="3" data-track-index="0">Two</section></main>';
  const seq = editableScenes(html);
  expect(seq.scenes).toHaveLength(2);
  expect(
    editableScenes(seq.edit({ action: "add_scene", after: "first", duration: 1 })).scenes.map(
      (s) => s.startTime,
    ),
  ).toEqual([0, 1, 4]);
  expect(
    editableScenes(updateElementInHtml(html, seq.scenes[0]!.id, { duration: 2 })).scenes,
  ).toHaveLength(2);
  expect(editableScenes(html.replace('data-start="3"', 'data-start="2"')).scenes).toHaveLength(0);
});
