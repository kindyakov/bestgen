import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import {
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { bundleToSingleHtml } from "@bestgen/hyperframes/compiler";
import { logger } from "@bestgen/logging";
import { isProjectInput } from "../projects/project-files";

type CompositionRevision = {
  folder: string;
  files: ReadonlySet<string>;
  html: string;
  videoPreview: boolean;
  publishedAt?: number;
};
export type CompositionSave = {
  source: "agent" | "undo" | "timeline" | "canvas";
  startedAt: number;
  finishedAt: number;
};

const log = logger("composition");
const revisions = new Map<string, CompositionRevision>();
const drafts = new Map<string, CompositionRevision>();
export const videoPreviewFile = ".bestgen-preview.webm";
let cacheRoot: string | undefined;

function snapshotRoot() {
  if (!cacheRoot) {
    const root = mkdtempSync(join(tmpdir(), "bestgen-preview-"));
    cacheRoot = root;
    process.once("exit", () => rmSync(root, { force: true, recursive: true, maxRetries: 2 }));
  }
  return cacheRoot;
}

type FileDigest = { stamp: string; hash: string };
type InputIndex = { root: string; folder: string; digests: Map<string, FileDigest> };
// Only published snapshots have a stable lifetime. Drafts are evicted independently.
const lastInputs = new Map<string, InputIndex>();

// HyperFrames probes an opaque timeline at 60 Hz to discover volume automation.
// For self-contained canvas scenes with static audio this redraws the entire
// movie on startup. Keep normal probing for external code and volume controls.
function canvasPreviewHtml(source: string, html: string) {
  if (
    !/<audio\b/i.test(source) ||
    /<script\b[^>]*\bsrc\s*=|\bimport\b|\beval\b|data-composition-src/i.test(source)
  )
    return html;
  const code = source
    .replace(/\bdata-volume\s*=\s*["'][\d.]+["']/gi, "")
    .replace(/\.dataset\.volume\b/g, "");
  if (/volume|__HF_RENDER_CAPTURE_MODE/i.test(code)) return html;
  return html.replace(/<head\b[^>]*>/i, "$&<script>window.__HF_RENDER_CAPTURE_MODE=true;</script>");
}

async function copyInputs(
  root: string,
  snapshot: string,
  previous?: InputIndex,
  draftHtml?: string,
) {
  const hash = createHash("sha256");
  const files = new Set<string>();
  const digests = new Map<string, FileDigest>();
  const unchanged: string[] = [];

  async function visit(directory: string) {
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      if (!isProjectInput(entry.name)) continue;
      const source = join(directory, entry.name);
      const info = await lstat(source, { bigint: true });
      if (info.isDirectory()) {
        await visit(source);
      } else if (info.isFile()) {
        const path = relative(root, source).split(sep).join("/");
        const stamp = [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(":");
        const cached = previous?.digests.get(path);
        const override = path === "index.html" && draftHtml !== undefined;
        let digest: FileDigest;
        if (!override && cached?.stamp === stamp) {
          digest = cached;
          unchanged.push(path);
        } else {
          const bytes = override ? Buffer.from(draftHtml) : await readFile(source);
          digest = { stamp, hash: createHash("sha256").update(bytes).digest("hex") };
          const expected = join(snapshot, path);
          await mkdir(dirname(expected), { recursive: true });
          await writeFile(expected, bytes);
        }
        digests.set(path, digest);
        hash.update(JSON.stringify([path, digest.hash]));
        files.add(path);
      }
    }
  }

  await visit(root);
  return { files, digests, unchanged, revision: hash.digest("hex") };
}

async function reuseInputs(previous: string, folder: string, paths: string[]) {
  // Never link to the editable project. Only share immutable files between snapshots.
  for (const path of paths) {
    const source = join(previous, path);
    const target = join(folder, path);
    await mkdir(dirname(target), { recursive: true });
    try {
      await link(source, target);
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        ["ENOTSUP", "EXDEV", "EPERM", "EMLINK", "ENOSYS"].includes(String(error.code))
      ))
        throw error;
      await copyFile(source, target);
    }
  }
}

export async function publishComposition(
  projectId: string,
  root: string,
  {
    validation = false,
    save,
    draftHtml,
  }: {
    validation?: boolean;
    save?: CompositionSave;
    draftHtml?: string;
  } = {},
) {
  const startedAt = performance.now();
  const folder = await mkdtemp(join(snapshotRoot(), "revision-"));
  let retained = false;
  let completed:
    | { revision: string; snapshotMs: number; bundleMs: number; entry: CompositionRevision }
    | undefined;
  try {
    const latest = lastInputs.get(projectId);
    const previous = latest?.root === root ? latest : undefined;
    const snapshot = await copyInputs(root, folder, previous, draftHtml);
    const { files } = snapshot;
    const draft = draftHtml !== undefined;
    const revision = draft ? `draft-${snapshot.revision}` : snapshot.revision;
    const cache = draft ? drafts : revisions;
    let bundleMs = 0;
    const identity = `${projectId}/${revision}`;
    let entry = cache.get(identity);
    if (!entry && previous) await reuseInputs(previous.folder, folder, snapshot.unchanged);
    const snapshotMs = Math.round(performance.now() - startedAt);
    if (!entry) {
      const bundlingAt = performance.now();
      const source = await readFile(join(folder, "index.html"), "utf8");
      if (!/\bdata-composition-id\s*=/.test(source)) {
        throw new Error("В index.html отсутствует композиция HyperFrames (data-composition-id).");
      }
      const html = await bundleToSingleHtml(folder, {
        runtime: "inline",
        inlineAssets: true,
        stampHfIds: true,
      });
      bundleMs = Math.round(performance.now() - bundlingAt);
      entry = cache.get(identity);
      if (!entry) {
        const videoPreview = /<canvas\b[^>]*\sdata-bestgen-video-preview(?=[\s=>])/i.test(source);
        entry = {
          folder,
          files,
          html: videoPreview ? canvasPreviewHtml(source, html) : html,
          videoPreview,
        };
        cache.set(identity, entry);
        retained = true;
      }
    }
    if (draft) {
      drafts.delete(identity);
      drafts.set(identity, entry);
      if (drafts.size > 12) {
        const oldest = drafts.keys().next().value!;
        const expired = drafts.get(oldest)!;
        drafts.delete(oldest);
        void rm(expired.folder, { recursive: true, force: true, maxRetries: 2 }).catch(
          () => undefined,
        );
      }
    } else {
      lastInputs.set(projectId, { root, folder: entry.folder, digests: snapshot.digests });
      completed = { revision, snapshotMs, bundleMs, entry };
    }
    return {
      files: [...files],
      revision,
      previewUrl: `/api/bestgen/preview/${identity}/index.html`,
      ...(entry.videoPreview &&
        !draft && {
          videoPreviewUrl: `/api/bestgen/preview/${identity}/${videoPreviewFile}`,
        }),
    };
  } finally {
    if (!retained) await rm(folder, { force: true, recursive: true, maxRetries: 2 });
    if (completed) {
      const { revision, entry, snapshotMs, bundleMs } = completed;
      const now = performance.now();
      const fields = {
        projectId,
        revision,
        durationMs: Math.round(now - startedAt),
        snapshotMs,
        bundleMs,
        reusedSnapshot: !retained,
      };
      if (validation) {
        log.info(fields, "composition.validated");
      } else if (entry.publishedAt === undefined || save) {
        const firstPublication = entry.publishedAt === undefined;
        entry.publishedAt ??= now;
        log.info(
          {
            ...fields,
            firstPublication,
            ...(save && {
              saveSource: save.source,
              saveMs: Math.round(save.finishedAt - save.startedAt),
              sinceSaveMs: Math.round(now - save.finishedAt),
            }),
          },
          "composition.published",
        );
      }
    }
  }
}

export function compositionPublishedAt(projectId: string, revision: string) {
  return revisions.get(`${projectId}/${revision}`)?.publishedAt;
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

const canvasTextScript = `<script>
addEventListener("message", (event) => {
  if (event.source !== parent || event.data?.type !== "bestgen:find-canvas-text") return;
  const { requestId, x, y } = event.data;
  const text = document.caretRangeFromPoint(x, y)?.startContainer;
  const element = text?.parentElement;
  if (text?.nodeType !== Node.TEXT_NODE || !element || !text.textContent?.trim() ||
      element.childNodes.length !== 1 || text.textContent.length > 8000 ||
      element.closest("script, style, template, [data-hidden]") ||
      element.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) return;
  const hit = document.elementFromPoint(x, y);
  if (!hit || !element.contains(hit)) return;
  const range = document.createRange();
  range.selectNodeContents(text);
  if (!Array.from(range.getClientRects()).some(r =>
    x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
  )) return;
  const hfId = element.getAttribute("data-hf-id");
  const id = element.id;
  if (!hfId && !id) return;
  parent.postMessage({ type: "bestgen:canvas-text", requestId, hfId, id, text: text.textContent }, "*");
});
</script>`;

// The parent cannot inspect decoded frames inside the opaque-origin composition.
const videoFrameScript = `<script>
addEventListener("message", (event) => {
  if (event.source !== parent || event.data?.type !== "bestgen:watch-preview-frame") return;
  const { requestId, time } = event.data;
  const url = new URL("./${videoPreviewFile}", location.href).href;
  const video = Array.from(document.querySelectorAll("video")).find(video =>
    (video.currentSrc || video.src) === url
  );
  const failed = Boolean(video?.error);
  const ready = video && video.readyState >= 2 && !video.seeking &&
    (time == null || Math.abs(video.currentTime - Math.min(time, video.duration)) <= 0.125);
  if (failed || ready) parent.postMessage({ type: "bestgen:preview-frame", requestId, failed }, "*");
});
</script>`;

export function readPreview(projectId: string, revision: string, file: string, source = false) {
  const identity = `${projectId}/${revision}`;
  const published = revisions.get(identity) ?? drafts.get(identity);
  if (!published) return undefined;
  if (file === "index.html" && !source)
    return (
      published.html +
      restoreSelectionScript +
      canvasTextScript +
      (published.videoPreview ? videoFrameScript : "")
    );
  if (published.files.has(file)) return Bun.file(join(published.folder, file));
  return undefined;
}

export function compositionSnapshot(projectId: string, revision: string) {
  return revisions.get(`${projectId}/${revision}`)?.folder;
}

export function videoPreviewSnapshot(projectId: string, revision: string) {
  const published = revisions.get(`${projectId}/${revision}`);
  return published?.videoPreview ? published.folder : undefined;
}
