import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { isProjectInput, projectPath, writeProjectFile } from "../projects/project-files";
type Snapshot = Map<string, { bytes: Buffer; digest: string }>;
export type TurnFile = { path: string; before: string | null; after: string | null };

export async function collectFiles(folder: string) {
  const files: Snapshot = new Map();
  async function visit(prefix: string) {
    const items = await readdir(join(folder, prefix), { withFileTypes: true });
    for (const entry of items) {
      if (!isProjectInput(entry.name) || entry.name.toLowerCase() === ".codex") continue;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile()) {
        const bytes = await readFile(projectPath(folder, path));
        files.set(path, { bytes, digest: createHash("sha256").update(bytes).digest("hex") });
      }
    }
  }
  await visit("");
  return files;
}

export function changedFiles(before: Snapshot, after: Snapshot): TurnFile[] {
  return [...new Set([...before.keys(), ...after.keys()])].flatMap((path) => {
    const old = before.get(path);
    const next = after.get(path);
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
  return (await readFile(path)).toString("base64");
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
) {
  const expected = direction === "apply" ? "before" : "after";
  const desired = direction === "apply" ? "after" : "before";
  const live = await Promise.all(
    changes.map(async (entry) => ({ entry, bytes: await bytesAt(folder, entry.path) })),
  );
  const conflicts = live.flatMap(({ entry, bytes }) =>
    bytes !== entry[expected] ? [entry.path] : [],
  );
  if (conflicts.length && !force) return conflicts;
  const applied: typeof live = [];
  try {
    for (const item of live) {
      if ((await bytesAt(folder, item.entry.path)) !== item.bytes)
        throw new Error(`Файл изменился во время применения: ${item.entry.path}`);
      await write(folder, item.entry.path, item.entry[desired]);
      applied.push(item);
    }
  } catch (problem) {
    for (const item of applied.reverse()) {
      if ((await bytesAt(folder, item.entry.path)) === item.entry[desired])
        await write(folder, item.entry.path, item.bytes);
    }
    throw problem;
  }
  return [];
}

export async function prepareAgentWorkspace(folder: string, source: Snapshot) {
  await mkdir(folder, { recursive: true });
  const previous = await collectFiles(folder);
  return applyFiles(folder, changedFiles(previous, source), "apply");
}
