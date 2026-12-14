import { expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assistantStream } from "../src/features/agent-turns/execution/assistant-stream";
import {
  changedFiles,
  collectFiles,
  applyFiles,
} from "../src/features/agent-turns/edits/turn-files";
import {
  copyMaterial,
  createCollection,
  putMaterial,
} from "../src/features/library/library.service";
import { createNarration } from "../src/features/narration/jobs/lifecycle";
import { synthesizeSpeech } from "../src/features/narration/providers/synthesis";
import { fixtureMp3, withSpeechSettings } from "./speech-fixture";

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

test.each([
  { path: "direct", alias: false },
  { path: "directory alias", alias: true },
])(
  "a project keeps its own copy until the selected material is explicitly reapplied ($path)",
  async ({ alias }) => {
    const folder = await mkdtemp(join(tmpdir(), "bestgen-collection-"));
    try {
      const storage = join(folder, "library");
      await mkdir(storage);
      const library = alias ? join(folder, "library-alias") : storage;
      if (alias) await symlink(storage, library, process.platform === "win32" ? "junction" : "dir");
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
      await putMaterial(
        library,
        collection.id,
        "style.md",
        "style",
        Buffer.from("Зелёный"),
        one.id,
      );
      expect(await readFile(join(project, copied.path), "utf8")).toBe("Синий");
      await copyMaterial(library, project, collection.id, one.id);
      expect(await readFile(join(project, copied.path), "utf8")).toBe("Зелёный");
      expect(await readFile(join(project, "design.md"), "utf8")).toBe("Зелёный");
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  },
);

test("speech uses the saved text, reports a rejected call and accepts a retry", async () => {
  const audio = fixtureMp3();
  let requests = 0;
  const response = (async (input) => {
    const request = input as Request;
    expect(request.url).toBe("https://routerai.ru/api/v1/audio/speech");
    expect((await request.json()).input).toBe("Проверка");
    if (++requests === 1) return Response.json({ error: "temporary" }, { status: 503 });
    return new Response(audio, { headers: { "content-type": "audio/mpeg" } });
  }) as typeof fetch;
  await withSpeechSettings(
    {
      provider: "routerai",
      model: "fixture/tts",
      voice: "fixture-voice",
      apiKey: "local-fake-routerai-token",
    },
    async () => {
      await expect(synthesizeSpeech("Проверка", response)).rejects.toThrow("503");
      expect(await synthesizeSpeech("Проверка", response)).toEqual({
        bytes: audio,
        extension: "mp3",
        duration: expect.any(Number),
      });
    },
  );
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
