import { expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assistantStream } from "../src/features/agent-turns/assistant-stream";
import { changedFiles, collectFiles, applyFiles } from "../src/features/agent-turns/turn-files";
import {
  copyMaterial,
  createCollection,
  putMaterial,
} from "../src/features/library/library.service";
import { createNarration, synthesizeSpeech } from "../src/features/narration/narration.service";

test("assistant streaming retains text only and drops replayed deltas", () => {
  const stream = assistantStream();
  const fragment = { type: "content_block_delta", delta: { type: "text_delta", text: "Первый " } };
  expect(stream.push(1, fragment)).toBe("Первый ");
  expect(stream.push(1, fragment)).toBe("Первый ");
  expect(
    stream.push(2, {
      type: "content_block_delta",
      delta: { type: "thinking_delta", thinking: "hidden" },
    }),
  ).toBe("Первый ");
  expect(stream.push(3, { ...fragment, delta: { ...fragment.delta, text: "кадр." } })).toBe(
    "Первый кадр.",
  );
  stream.clear();
  expect(stream.push(1, fragment)).toBe("");
});

test("undo handles binary files and requires confirmation after a newer manual edit", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-undo-"));
  try {
    const handle = join(folder, "asset.bin");
    await writeFile(handle, Buffer.from([0, 4, 5]));
    const before = await collectFiles(folder);
    await writeFile(handle, Buffer.from([5, 6, 8]));
    const changes = changedFiles(before, await collectFiles(folder));
    await writeFile(handle, Buffer.from([7, 7]));
    expect(await applyFiles(folder, changes, "undo")).toEqual(["asset.bin"]);
    expect(await readFile(handle)).toEqual(Buffer.from([7, 7]));
    expect(await applyFiles(folder, changes, "undo", true)).toEqual([]);
    expect(await readFile(handle)).toEqual(Buffer.from([0, 4, 5]));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("a project keeps its own copy until the selected material is explicitly reapplied", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-collection-"));
  try {
    const library = join(folder, "library");
    const project = join(folder, "project");
    await mkdir(project);
    const collection = await createCollection(library, "Рабочий стиль");
    const one = await putMaterial(
      library,
      collection.id,
      "style.md",
      "style",
      Buffer.from("Синий"),
    );
    const copied = await copyMaterial(library, project, collection.id, one.id);
    await putMaterial(library, collection.id, "style.md", "style", Buffer.from("Зелёный"), one.id);
    expect(await readFile(join(project, copied.path), "utf8")).toBe("Синий");
    await copyMaterial(library, project, collection.id, one.id);
    expect(await readFile(join(project, copied.path), "utf8")).toBe("Зелёный");
    expect(await readFile(join(project, "design.md"), "utf8")).toBe("Зелёный");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("speech uses the saved text, reports a rejected call and accepts a retry", async () => {
  const previous = process.env.ROUTERAI_API_KEY;
  const previousProvider = process.env.BESTGEN_TTS_PROVIDER;
  process.env.BESTGEN_TTS_PROVIDER = "routerai";
  process.env.ROUTERAI_API_KEY = "local-fake-routerai-token";
  let requests = 0;
  const response = (async (input) => {
    const request = input as Request;
    expect(request.url).toBe("https://routerai.ru/api/v1/audio/speech");
    expect((await request.json()).input).toBe("Проверка");
    if (++requests === 1) return Response.json({ error: "temporary" }, { status: 503 });
    return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } });
  }) as typeof fetch;
  try {
    await expect(synthesizeSpeech("Проверка", response)).rejects.toThrow("503");
    expect(await synthesizeSpeech("Проверка", response)).toEqual(new Uint8Array([1, 2, 3]));
  } finally {
    if (previous === undefined) delete process.env.ROUTERAI_API_KEY;
    else process.env.ROUTERAI_API_KEY = previous;
    if (previousProvider === undefined) delete process.env.BESTGEN_TTS_PROVIDER;
    else process.env.BESTGEN_TTS_PROVIDER = previousProvider;
  }
});

test("a second synthesis cannot start for the same project until the first finishes", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-synthesis-lock-"));
  try {
    const first = createNarration(folder);
    const duplicate = createNarration(folder);
    await expect(duplicate).rejects.toThrow("Озвучка проекта уже создаётся.");
    await expect(first).rejects.toThrow("Сначала сохраните текст диктора.");
    await expect(createNarration(folder)).rejects.toThrow("Сначала сохраните текст диктора.");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("Codex settings stay outside the agent turn's project files", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-agent-settings-"));
  try {
    await mkdir(join(folder, ".codex"));
    await writeFile(join(folder, ".codex", "config.toml"), '[windows]\nsandbox = "mxc"\n');
    await writeFile(join(folder, "index.html"), "<main></main>");
    expect([...(await collectFiles(folder)).keys()]).toEqual(["index.html"]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
