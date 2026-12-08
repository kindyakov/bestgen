import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { bundleToSingleHtml } from "@hyperframes/core/compiler";

const root = fileURLToPath(new URL(".", import.meta.url));
const dir = resolve(root, "scene");
const out = resolve(root, "dist");
await mkdir(out, { recursive: true });
await copyFile(resolve(root, "index.html"), resolve(out, "index.html"));
let revision;
async function compile() {
  const source = await readFile(resolve(dir, "index.html"));
  const next = createHash("sha256").update(source).digest("hex");
  if (next === revision) return;
  const html = await bundleToSingleHtml(dir, { runtime: "inline", inlineAssets: true });
  for (const [name, content] of [
    ["preview.json", JSON.stringify({ html })],
    ["project.json", JSON.stringify({ folder: dir, revision: next })],
  ]) {
    const target = resolve(out, name);
    await writeFile(target + ".new", content);
    await rename(target + ".new", target);
  }
  revision = next;
}
await compile();
let busy = false;
const watch = setInterval(async () => {
  if (busy) return;
  busy = true;
  try {
    await compile();
  } catch (e) {
    console.error(e.message);
  } finally {
    busy = false;
  }
}, 450);
const gateway = spawn(
  process.execPath,
  [
    resolve(root, "node_modules/workerdeck/build/cli.mjs"),
    "--config",
    resolve(root, "workerdeck.config.mjs"),
    "--state-dir",
    resolve(root, ".state"),
    "--host",
    "127.0.0.1",
    "--port",
    "4289",
  ],
  { cwd: root, stdio: "inherit", windowsHide: true },
);
gateway.on("exit", (code) => {
  clearInterval(watch);
  process.exitCode = code ?? 1;
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => gateway.kill());
