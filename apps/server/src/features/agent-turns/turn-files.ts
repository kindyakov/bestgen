import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { isProjectInput, projectPath, writeProjectFile } from "../projects/project-files";
type Snapshot = Map<string, { bytes: Buffer; digest: string }>;
export type TurnFile = { path: string; before: string | null; after: string | null };

// Variant narration state that an agent can edit. Job receipts and paid takes stay in the variant.
export const narrationTurnPaths = [
  ".bestgen-narration-settings.json",
  ".bestgen-pronunciation.json",
  ".bestgen-narration/selections.json",
];

const assetName = /^assets\/narration\/([a-f0-9]{64})\.(mp3|wav)$/;

function snapshotFile(bytes: Buffer) {
  return { bytes, digest: createHash("sha256").update(bytes).digest("hex") };
}

export async function collectFiles(folder: string, narration = false) {
  const files: Snapshot = new Map();
  async function visit(prefix: string) {
    const items = await readdir(join(folder, prefix), { withFileTypes: true });
    for (const entry of items) {
      if (!isProjectInput(entry.name) || entry.name.toLowerCase() === ".codex") continue;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile()) {
        const bytes = await readFile(projectPath(folder, path));
        files.set(path, snapshotFile(bytes));
      }
    }
  }
  await visit("");
  if (narration) {
    for (const path of narrationTurnPaths) {
      const bytes = await bytesAt(folder, path);
      if (bytes !== null) files.set(path, snapshotFile(bytes));
    }
  }
  return files;
}

export function filePrecondition(before: Snapshot, path: string): TurnFile {
  const bytes = before.get(path)?.bytes.toString("base64") ?? null;
  return { path, before: bytes, after: bytes };
}

export function changedFiles(
  before: Snapshot,
  after: Snapshot,
  stagedAudio: ReadonlySet<string> = new Set(),
): TurnFile[] {
  return [...new Set([...before.keys(), ...after.keys()])].flatMap((path) => {
    const old = before.get(path);
    const next = after.get(path);
    if (!old && next && stagedAudio.has(path)) {
      if (assetName.exec(path)?.[1] !== next.digest)
        throw new Error(`Сохранённая запись изменена в рабочей папке: ${path}`);
      return [];
    }
    return old?.digest === next?.digest
      ? []
      : [
          {
            path,
            before: old?.bytes.toString("base64") ?? null,
            after: next?.bytes.toString("base64") ?? null,
          },
        ];
  });
}

async function bytesAt(folder: string, file: string) {
  const path = projectPath(folder, file);
  const metadata = await lstat(path).catch((error) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (!metadata) return null;
  if (!metadata.isFile()) throw new Error(`Это не обычный файл проекта: ${file}`);
  return readFile(path);
}

async function write(folder: string, file: string, bytes: string | null) {
  if (bytes === null) await rm(projectPath(folder, file), { force: true });
  else if (!(await writeProjectFile(folder, file, Buffer.from(bytes, "base64"))))
    throw new Error(`Файл уже сохраняется: ${file}`);
}

export async function applyFiles(
  folder: string,
  changes: TurnFile[],
  direction: "apply" | "undo",
  force = false,
  signal?: AbortSignal,
) {
  const expected = direction === "apply" ? "before" : "after";
  const desired = direction === "apply" ? "after" : "before";
  const ordered = [...changes].sort((a, b) => order(a) - order(b));
  function order(entry: TurnFile) {
    // Stage audio and timing sidecars first. Drop obsolete inputs after changing the reference.
    if (entry.path === "index.html") return 1;
    return entry[desired] === null ? 2 : 0;
  }
  const contents = async (path: string) =>
    (await bytesAt(folder, path))?.toString("base64") ?? null;
  const live = await Promise.all(
    ordered.map(async (entry) => ({ entry, bytes: await contents(entry.path) })),
  );
  signal?.throwIfAborted();
  const conflicts = live.flatMap(({ entry, bytes }) =>
    bytes !== entry[expected] ? [entry.path] : [],
  );
  if (conflicts.length && !force) return conflicts;
  const applied: typeof live = [];
  try {
    for (const item of live) {
      signal?.throwIfAborted();
      if ((await contents(item.entry.path)) !== item.bytes)
        throw new Error(`Файл изменился во время применения: ${item.entry.path}`);
      if (item.bytes === item.entry[desired]) continue;
      await write(folder, item.entry.path, item.entry[desired]);
      applied.push(item);
    }
    signal?.throwIfAborted();
  } catch (problem) {
    for (const item of applied.reverse()) {
      if ((await contents(item.entry.path)) === item.entry[desired])
        await write(folder, item.entry.path, item.bytes);
    }
    throw problem;
  }
  return [];
}

export async function prepareAgentWorkspace(folder: string, source: Snapshot) {
  await mkdir(folder, { recursive: true });
  const previous = await collectFiles(folder, true);
  return applyFiles(folder, changedFiles(previous, source), "apply");
}
