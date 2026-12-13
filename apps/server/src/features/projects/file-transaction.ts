import { lstat, open, readFile, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { withLocalFileLock } from "../../infrastructure/local-file-lock";
import { isProjectInput, projectPath, writeProjectFile } from "./project-files";

const journal = ".bestgen-file-transaction.json";
const lockName = ".bestgen-file-transaction.lock";
const projectBusy = "Проект уже сохраняется.";

async function withProjectFileLock<T>(folder: string, operation: () => Promise<T>) {
  await regularPath(folder, lockName);
  return withLocalFileLock(projectPath(folder, lockName), projectBusy, operation);
}
const active = new Map<string, Promise<unknown>>();
const bytes = z.string().nullable();
const change = z.object({ path: z.string(), before: bytes, after: bytes });
export type ProjectFileChange = z.infer<typeof change>;

export function isEditableProjectPath(path: string) {
  return editablePath(path, false);
}

export function isRecoverableProjectPath(path: string) {
  return editablePath(path, true);
}

function editablePath(path: string, recovering: boolean) {
  return path.split("/").every(
    (part, index, parts) =>
      part &&
      part !== "." &&
      part !== ".." &&
      !/[\\:]/.test(part) &&
      (isProjectInput(part.toLowerCase()) ||
        // Old agent snapshots admitted mixed-case notes. Permit only plain-text
        // leaves here, so aliases of data files and service directories stay excluded.
        (recovering &&
          index === parts.length - 1 &&
          isProjectInput(part) &&
          /^\.bestgen-[\p{L}\p{N} _.-]+\.txt$/iu.test(part))) &&
      part.toLowerCase() !== ".codex" &&
      (process.platform !== "win32" || !/[. ]$/.test(part)),
  );
}

async function regularPath(folder: string, file: string) {
  const path = projectPath(folder, file);
  const info = await lstat(path, { throwIfNoEntry: false });
  if (info && !info.isFile()) throw new Error(`Это не обычный файл проекта: ${file}`);
  let parent = dirname(path);
  while (parent !== resolve(folder)) {
    const directory = await lstat(parent, { throwIfNoEntry: false });
    if (directory && !directory.isDirectory())
      throw new Error(`Папка материала должна находиться внутри проекта: ${file}`);
    parent = dirname(parent);
  }
  return info ? path : null;
}

export async function readProjectBytes(folder: string, file: string, limit?: number) {
  const path = await regularPath(folder, file);
  if (!path) return null;
  if (limit === undefined) return readFile(path);
  const input = await open(path, "r");
  try {
    const buffer = Buffer.alloc(limit);
    const { bytesRead } = await input.read(buffer);
    return buffer.subarray(0, bytesRead);
  } finally {
    await input.close();
  }
}

export async function fileContents(folder: string, file: string) {
  return (await readProjectBytes(folder, file))?.toString("base64") ?? null;
}

async function write(folder: string, file: string, contents: string | null, durable: boolean) {
  if (contents === null) {
    await regularPath(folder, file);
    await rm(projectPath(folder, file), { force: true });
  } else if (
    !(await writeProjectFile(folder, file, Buffer.from(contents, "base64"), undefined, durable))
  ) {
    throw new Error(`Файл уже сохраняется: ${file}`);
  }
}

async function rollBack(folder: string, entries: ProjectFileChange[], durable: boolean) {
  for (const { path, before, after } of [...entries].reverse()) {
    if ((await fileContents(folder, path)) === after) await write(folder, path, before, durable);
  }
}

export async function waitForProjectFiles(folder: string) {
  const root = resolve(folder);
  for (let current = active.get(root); current; current = active.get(root))
    await current.catch(() => undefined);
}

async function recover(folder: string, allowed: (path: string) => boolean) {
  const serialized = await readProjectBytes(folder, journal);
  if (!serialized) return;
  const entries = z.array(change).parse(JSON.parse(serialized.toString("utf8")));
  if (entries.some(({ path }) => !allowed(path)))
    throw new Error("Не удалось восстановить прерванное сохранение проекта.");
  await rollBack(folder, entries, true);
  await rm(projectPath(folder, journal), { force: true });
}

export async function recoverProjectFiles(folder: string, allowed: (path: string) => boolean) {
  const root = resolve(folder);
  while (active.has(root)) await waitForProjectFiles(root);
  if (!(await regularPath(root, journal))) return;
  while (active.has(root)) await waitForProjectFiles(root);
  return track(
    root,
    withProjectFileLock(root, () => recover(root, allowed)),
  );
}

async function track<T>(root: string, operation: Promise<T>) {
  active.set(root, operation);
  try {
    return await operation;
  } finally {
    active.delete(root);
  }
}

export async function withProjectFileMutation<T>(folder: string, operation: () => Promise<T>) {
  const root = resolve(folder);
  while (active.has(root)) await waitForProjectFiles(root);
  return track(
    root,
    withProjectFileLock(root, async () => {
      if (await readProjectBytes(root, journal))
        throw new Error("Сначала восстановите прерванное сохранение проекта.");
      return operation();
    }),
  );
}

export function applyProjectFiles(
  folder: string,
  changes: ProjectFileChange[],
  {
    force = false,
    durable = false,
    signal,
  }: { force?: boolean; durable?: boolean; signal?: AbortSignal } = {},
) {
  const root = resolve(folder);
  if (active.has(root)) throw new Error(projectBusy);
  return withProjectFileMutation(root, () => apply(root, changes, force, durable, signal));
}

async function apply(
  folder: string,
  changes: ProjectFileChange[],
  force: boolean,
  durable: boolean,
  signal?: AbortSignal,
) {
  const ordered = [...changes].sort((a, b) => order(a) - order(b));
  function order(entry: ProjectFileChange) {
    if (entry.path === "index.html") return 1;
    return entry.after === null ? 2 : 0;
  }
  const live = await Promise.all(
    ordered.map(async (entry) => ({ entry, before: await fileContents(folder, entry.path) })),
  );
  signal?.throwIfAborted();
  const conflicts = live.flatMap(({ entry, before }) =>
    before !== entry.before ? [entry.path] : [],
  );
  if (conflicts.length && !force) return conflicts;
  const edits = live.flatMap(({ entry, before }) =>
    before === entry.after ? [] : [{ ...entry, before }],
  );
  if (!edits.length) return [];
  if (durable) {
    if (!(await writeProjectFile(folder, journal, JSON.stringify(edits), undefined, true)))
      throw new Error("Не удалось подготовить сохранение проекта.");
  }
  const applied: ProjectFileChange[] = [];
  try {
    for (const entry of edits) {
      signal?.throwIfAborted();
      if ((await fileContents(folder, entry.path)) !== entry.before)
        throw new Error(`Файл изменился во время применения: ${entry.path}`);
      await write(folder, entry.path, entry.after, durable);
      applied.push(entry);
    }
    signal?.throwIfAborted();
    if (durable) await rm(projectPath(folder, journal), { force: true });
  } catch (problem) {
    await rollBack(folder, applied, durable);
    if (durable) await rm(projectPath(folder, journal), { force: true });
    throw problem;
  }
  return [];
}
