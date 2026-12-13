import { randomUUID } from "node:crypto";
import { copyFile, lstat, mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { renameFile } from "../../infrastructure/rename-file";
import userFiles from "../../infrastructure/user-files.json";

const internalPaths = new Set([".git", userFiles.variants, userFiles.library, "node_modules"]);
export const projectVariantsDirectory = "variants";

export function parentProjectFolder(folder: string) {
  const variants = dirname(folder);
  const storage = dirname(variants);
  if (basename(variants) === projectVariantsDirectory && basename(storage) === userFiles.variants)
    return dirname(storage);
}

export function isProjectInput(name: string) {
  return (
    !internalPaths.has(name) &&
    !name.startsWith(".bestgen-") &&
    !/^\.env(?:$|\.)/i.test(name) &&
    !/\.(?:pem|pfx|key)$/i.test(name)
  );
}

export function projectPath(folder: string, file: string) {
  const path = resolve(folder, file);
  const local = relative(folder, path);
  if (
    !local ||
    local === ".." ||
    local.startsWith("../") ||
    local.startsWith("..\\") ||
    isAbsolute(local) ||
    /^[a-z]:/i.test(local)
  )
    throw new Error("Файл находится вне проекта.");
  return path;
}

const updates = new Set<string>();
const archivedFolders = new Set<string>();

export function isArchivedProjectFolder(folder: string) {
  return archivedFolders.has(resolve(folder));
}

export async function archiveProjectFolder(folder: string, destination: string) {
  const root = resolve(folder);
  if (archivedFolders.has(root) || [...updates].some((file) => file.startsWith(`${root}${sep}`))) {
    return false;
  }
  archivedFolders.add(root);
  try {
    await rename(root, destination);
    return true;
  } catch (error) {
    archivedFolders.delete(root);
    throw error;
  }
}

export async function writeProjectFile(
  folder: string,
  file: string,
  data: string | Uint8Array,
  expected?: string,
  durable = false,
) {
  return replaceProjectFile(
    folder,
    file,
    (temporary) => writeFile(temporary, data, { flag: "wx", flush: durable }),
    expected,
  );
}

export async function copyProjectFile(folder: string, file: string, source: string) {
  return replaceProjectFile(folder, file, async (temporary) => {
    await copyFile(source, temporary);
    const handle = await open(temporary, "r+");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  });
}

async function replaceProjectFile(
  folder: string,
  file: string,
  writeTemporary: (path: string) => Promise<void>,
  expected?: string,
) {
  const path = projectPath(folder, file);
  if (isArchivedProjectFolder(folder) || updates.has(path)) return false;
  updates.add(path);
  const temporary = join(dirname(path), `.bestgen-write-${randomUUID()}.tmp`);
  try {
    let parent = dirname(path);
    while (parent !== resolve(folder)) {
      const current = await lstat(parent).catch((error) => {
        if (error.code === "ENOENT") return undefined;
        throw error;
      });
      if (current && !current.isDirectory())
        throw new Error("Папка материала должна находиться внутри проекта.");
      parent = dirname(parent);
    }
    await mkdir(dirname(path), { recursive: true });
    await writeTemporary(temporary);
    if (expected !== undefined && (await readFile(path, "utf8")) !== expected) return false;
    await renameFile(temporary, path);
    return true;
  } finally {
    updates.delete(path);
    await rm(temporary, { force: true });
  }
}
