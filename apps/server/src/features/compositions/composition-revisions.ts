import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { bundleToSingleHtml } from "@bestgen/hyperframes/compiler";
import { isProjectInput } from "../projects/project-files";
const revisions = new Map<string, { folder: string; files: ReadonlySet<string>; html: string }>();
let cacheRoot: string | undefined;

function snapshotRoot() {
  if (!cacheRoot) {
    const root = mkdtempSync(join(tmpdir(), "bestgen-preview-"));
    cacheRoot = root;
    process.once("exit", () => rmSync(root, { force: true, recursive: true, maxRetries: 2 }));
  }
  return cacheRoot;
}

async function copyInputs(root: string, snapshot: string) {
  const hash = createHash("sha256");
  const files = new Set<string>();

  async function visit(directory: string) {
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      if (!isProjectInput(entry.name)) continue;
      const source = join(directory, entry.name);
      const info = await lstat(source);
      if (info.isDirectory()) {
        await visit(source);
      } else if (info.isFile()) {
        const path = relative(root, source).split(sep).join("/");
        const bytes = await readFile(source);
        hash.update(JSON.stringify([path, createHash("sha256").update(bytes).digest("hex")]));
        const expected = join(snapshot, path);
        await mkdir(dirname(expected), { recursive: true });
        await writeFile(expected, bytes);
        files.add(path);
      }
    }
  }

  await visit(root);
  return { files, revision: hash.digest("hex") };
}

export async function publishComposition(projectId: string, root: string) {
  const folder = await mkdtemp(join(snapshotRoot(), "revision-"));
  let retained = false;
  try {
    const { files, revision } = await copyInputs(root, folder);
    const identity = `${projectId}/${revision}`;
    if (!revisions.has(identity)) {
      const source = await readFile(join(folder, "index.html"), "utf8");
      if (!/\bdata-composition-id\s*=/.test(source)) {
        throw new Error("В index.html отсутствует композиция HyperFrames (data-composition-id).");
      }
      const html = await bundleToSingleHtml(folder, {
        runtime: "inline",
        inlineAssets: true,
        stampHfIds: true,
      });
      if (!revisions.has(identity)) {
        revisions.set(identity, { folder, files, html });
        retained = true;
      }
    }
    return { revision, previewUrl: `/api/bestgen/preview/${identity}/index.html` };
  } finally {
    if (!retained) await rm(folder, { force: true, recursive: true, maxRetries: 2 });
  }
}

// The composition iframe has an opaque origin. Resolve the saved source identity inside it.
const restoreSelectionScript = `<script>
addEventListener("message", (event) => {
  if (event.source !== parent || event.data?.type !== "bestgen:restore-selection") return;
  const { hfId, id } = event.data;
  const selector = hfId ? '[data-hf-id="' + CSS.escape(hfId) + '"]' : id ? "#" + CSS.escape(id) : null;
  if (!selector) return;
  requestAnimationFrame(() => {
    const el = document.querySelector(selector);
    if (!el) return;
    parent.postMessage({ source: "hf-preview", type: "element-picked", elementInfo: {
      id: el.id || null, selector, tagName: el.localName, label: el.id || el.localName,
      boundingBox: el.getBoundingClientRect().toJSON(), textContent: el.textContent,
      dataAttributes: Object.fromEntries(Array.from(el.attributes).filter(a => a.name.startsWith("data-")).map(a => [a.name, a.value]))
    } }, "*");
  });
});
</script>`;

export function readPreview(projectId: string, revision: string, file: string) {
  const published = revisions.get(`${projectId}/${revision}`);
  if (!published) return undefined;
  if (file === "index.html") return published.html + restoreSelectionScript;
  if (published.files.has(file)) return Bun.file(join(published.folder, file));
  return undefined;
}

export function compositionSnapshot(projectId: string, revision: string) {
  return revisions.get(`${projectId}/${revision}`)?.folder;
}

export function compositionFiles(projectId: string, revision: string) {
  return revisions.get(`${projectId}/${revision}`)?.files;
}
