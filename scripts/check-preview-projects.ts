import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  publishComposition,
  renderSnapshot,
} from "../apps/server/src/features/compositions/composition-revisions";
import { startExport } from "../apps/server/src/features/exports/export.service";

const [cat, clay, echo, ...rest] = process.argv.slice(2);
assert.ok(
  cat && clay && !rest.length,
  "bun run test:preview:projects <Cat folder> <Clay folder> [Echo folder]",
);
const release = resolve(import.meta.dir, "../release");
await mkdir(release, { recursive: true });
const root = await mkdtemp(join(release, "preview-"));
process.stdout.write("Preview fixtures and exports in " + root + "\n");
for (const [name, source, fps] of [
  ["Cat", cat, 30],
  ["Clay", clay, 24],
  ["Echo", echo, 30],
] as const) {
  if (!source) continue;
  const project = join(root, name);
  const original = await realpath(source);
  const html = await readFile(join(original, "index.html"), "utf8");
  const rate = /(<main\b[^>]*?\bdata-fps=")(?:30|24)(")/g;
  assert.equal([...html.matchAll(rate)].length, 1, "Missing root FPS in " + name);
  await mkdir(project);
  await cp(join(original, "assets"), join(project, "assets"), { recursive: true });
  await writeFile(
    join(project, "index.html"),
    html.replace(rate, (_, prefix, suffix) => prefix + fps + suffix),
  );
  const id = crypto.randomUUID();
  const { revision } = await publishComposition(id, project);
  const snapshot = renderSnapshot(id, revision);
  assert.ok(snapshot);
  const job = startExport(id, revision, name, snapshot);
  const deadline = Date.now() + 30 * 60_000;
  while (job.status === "running" || job.status === "queued") {
    assert.ok(Date.now() < deadline, name + " export timed out");
    await Bun.sleep(500);
  }
  assert.equal(job.status, "ready", job.message);
  await cp(job.output, join(root, name + ".mp4"));
}
const test = Bun.spawn(
  [process.execPath, join(import.meta.dir, "test-browser.ts"), "--group", "editor/preview"],
  {
    env: { ...process.env, BESTGEN_PREVIEW_CHECK: root },
    stdout: "inherit",
    stderr: "inherit",
  },
);
process.exitCode = await test.exited;
