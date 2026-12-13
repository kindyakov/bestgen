import assert from "node:assert/strict";
import { copyFile, cp, mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { openProject } from "../../apps/server/src/features/projects/project.service";
import { createProjectVariant } from "../../apps/server/src/features/projects/project-variants";
import {
  createCollection,
  libraryFolder,
  putMaterial,
  readMaterial,
} from "../../apps/server/src/features/library/library.service";
import {
  saveNarrationSettings,
  speechProvider,
} from "../../apps/server/src/features/narration/providers/settings/studio";
import { persistChat, readChat } from "../../apps/server/src/features/agent-turns/chat.service";
import { stateDirectory } from "../../packages/workerdeck/src/gateway";

import { snapshot } from "./update-snapshot";
// Run in a separate process: WorkerDeck resolves the state path at module load.
const [, , exe, data] = process.argv;
assert.ok(exe && data);
assert.equal(stateDirectory, join(data, "state"));
const project = join(data, "project");
const library = join(data, "library");
await mkdir(project, { recursive: true });
await mkdir(library);
const { projectId } = await openProject(project);
const variant = await createProjectVariant(projectId, { name: "Копия", mode: "duplicate" });
assert.notEqual(variant.projectId, projectId);
await writeFile(join(data, "заметки.bin"), crypto.getRandomValues(new Uint8Array(64)));
const { id } = await createCollection(await libraryFolder(library), "Материалы");
const asset = await putMaterial(library, id, "sample.png", "image", Uint8Array.of(137, 80, 78, 71));
await readMaterial(library, id, asset.id);
const apiKey = crypto.randomUUID();
await saveNarrationSettings({ provider: "routerai", model: "model", voice: "voice", apiKey });
assert.ok((await speechProvider()).token === apiKey);
await persistChat(projectId, "codex", {
  running: false,
  messages: [{ id: crypto.randomUUID(), role: "author", text: "История" }],
});
const message = (await readChat(projectId, "codex")).messages[0];
assert.ok(message && "text" in message && message.text === "История");

const before = await snapshot(data);
const fixture = await mkdtemp(join(dirname(dirname(exe)), "maintenance-"));
const helper = join(fixture, "bestgen.exe");
await copyFile(exe, helper);
const target = join(fixture, "install");
const runtime = join(target, "runtime");
const stage = join(target, "runtime.installing");
async function owned(folder: string) {
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, ".bestgen-runtime"), "");
}
async function run(command: string, expected: number) {
  const child = Bun.spawn([helper, "--" + command + "-runtime", target], { stderr: "pipe" });
  const error = await new Response(child.stderr).text();
  assert.equal(await child.exited, expected, command + " failed");
  if (expected)
    assert.ok(
      error.includes("Перенесите пользовательские данные"),
      "Unexpected refusal: " + command,
    );
}

// A valid miniature payload prevents an unrelated extraction error from passing a guard test.
const payload = join(fixture, "payload");
for (const name of [
  "bun.exe",
  "scripts/start.ts",
  "apps/studio/.next/BUILD_ID",
  "apps/server/dist/index.js",
  "chrome/chrome-headless-shell.exe",
  "ffmpeg/bin/ffmpeg.exe",
  "ffmpeg/bin/ffprobe.exe",
  "node_modules/demo/index.html",
  "node_modules/demo/messages.json",
]) {
  await Bun.write(join(payload, name), "replacement");
}
const tar = Bun.spawn([
  "tar.exe",
  "-czf",
  join(fixture, "bestgen-runtime.tar.gz"),
  "-C",
  payload,
  ".",
]);
assert.equal(await tar.exited, 0);
const samples = [
  "project",
  "project/.bestgen",
  "library",
  "state/narration-settings.json",
  "state/chats",
];
for (const sample of samples) {
  const file = join(data, sample);
  for (const command of ["install", "recover", "uninstall"]) {
    const folder = command === "recover" ? stage : runtime;
    await owned(folder);
    const copy = join(folder, "saved", sample);
    await mkdir(dirname(copy), { recursive: true });
    await cp(file, copy, { recursive: true });
    const saved = await snapshot(folder);
    await run(command, 1);
    assert.deepEqual(await snapshot(folder), saved, command + " changed " + sample);
    await rm(folder, { recursive: true });
  }
}

const adjacent = join(target, "User data");
await cp(data, adjacent, { recursive: true });
await owned(runtime);
await writeFile(join(runtime, "old.txt"), "old");
await run("install", 0);
assert.equal(await Bun.file(join(runtime, "bun.exe")).text(), "replacement");
assert.ok(!(await Bun.file(join(runtime, "old.txt")).exists()));
assert.deepEqual(await snapshot(adjacent), before);
await owned(stage);
await rename(runtime, join(stage, "previous"));
await writeFile(join(stage, "bestgen.exe"), "pending");
await owned(runtime);
await run("recover", 0);
assert.equal(await Bun.file(join(runtime, "bun.exe")).text(), "replacement");
assert.ok(!(await readdir(target)).includes("runtime.installing"));
assert.deepEqual(await snapshot(adjacent), before);
await run("uninstall", 0);
assert.ok(!(await readdir(target)).includes("runtime"));
assert.deepEqual(await snapshot(adjacent), before);
process.stdout.write(
  "PASS user data: update, interrupted recovery, uninstall and 15 refusal cases\n",
);
