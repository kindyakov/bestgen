import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync } from "node:fs";
import { lstat, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { isArchivedProjectFolder, projectPath, writeProjectFile } from "../projects/project-files";
import { settingsDirectory } from "./speech-provider";

const stateName = ".bestgen-narration";
const dictionaryName = ".bestgen-pronunciation.json";
const dictionaryLimit = 256 * 1024;
const variantBusy = "Для этого варианта уже выполняется сборка озвучки.";

export const narrationId = z.uuid();
export const pronunciationDictionary = z.array(
  z.object({ word: z.string().trim().min(1), pronunciation: z.string().trim().min(1) }),
);

function database(path: string) {
  const existing = lstatSync(path, { throwIfNoEntry: false });
  if (existing && !existing.isFile()) throw new Error("Служебное хранилище озвучки недоступно.");
  return new Database(path);
}

export function narrationState(folder: string, create = true) {
  const root = projectPath(folder, stateName);
  const existing = lstatSync(root, { throwIfNoEntry: false });
  if (existing && !existing.isDirectory())
    throw new Error("Служебная папка озвучки должна находиться внутри варианта.");
  if (!existing && !create) return;
  if (!existing) mkdirSync(root, { recursive: true, mode: 0o700 });
  const takesDirectory = join(root, "takes");
  const jobsDirectory = join(root, "jobs");
  for (const directory of [takesDirectory, jobsDirectory]) {
    const info = lstatSync(directory, { throwIfNoEntry: false });
    if (info && !info.isDirectory()) throw new Error("Служебное хранилище озвучки недоступно.");
  }
  return { root, takesDirectory, jobsDirectory };
}

function variantRegistry() {
  const root = settingsDirectory();
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const registry = database(join(root, "narration-storage.sqlite"));
  try {
    registry.run("PRAGMA busy_timeout = 1000");
    registry.run("CREATE TABLE IF NOT EXISTS variants (id TEXT PRIMARY KEY, root TEXT NOT NULL)");
    return registry;
  } catch (error) {
    registry.close();
    throw error;
  }
}

export function tryNarrationLock(folder: string) {
  if (isArchivedProjectFolder(folder)) throw new Error("Вариант удалён из проекта.");
  const state = narrationState(folder)!;
  const lock = database(join(state.root, "assembly.lock"));
  try {
    lock.run("BEGIN IMMEDIATE");
    const newVariant = !lock.query("SELECT name FROM sqlite_schema WHERE name = 'variant'").get();
    if (newVariant) {
      lock.run("CREATE TABLE variant (id TEXT NOT NULL)");
      lock.run("INSERT INTO variant (id) VALUES (?)", [randomUUID()]);
      lock.run("COMMIT");
      lock.run("BEGIN IMMEDIATE");
    }
    const id = narrationId.parse(
      lock.query<{ id: string }, []>("SELECT id FROM variant").get()?.id,
    );
    return { ...state, variantId: id, unlock: () => lock.close() };
  } catch (error) {
    lock.close();
    if ((error as { code?: string }).code === "SQLITE_BUSY") return;
    throw error;
  }
}

export function trackNarrationStorage({ variantId, root }: { variantId: string; root: string }) {
  const registry = variantRegistry();
  try {
    registry.run("INSERT OR REPLACE INTO variants (id, root) VALUES (?, ?)", [variantId, root]);
  } finally {
    registry.close();
  }
}

export function requireNarrationLock(folder: string) {
  const lock = tryNarrationLock(folder);
  if (!lock) throw new Error(variantBusy);
  return lock;
}

export function readNarrationVariantId(folder: string) {
  const state = narrationState(folder, false);
  const path = state && join(state.root, "assembly.lock");
  if (!path || !lstatSync(path, { throwIfNoEntry: false })?.isFile()) return;
  const lock = new Database(path, { readonly: true });
  try {
    return narrationId
      .optional()
      .parse(lock.query<{ id: string }, []>("SELECT id FROM variant").get()?.id);
  } catch (error) {
    if (!(error as Error).message?.includes("no such table: variant")) throw error;
  } finally {
    lock.close();
  }
}

export async function readPronunciationDictionary(directory: string) {
  const path = join(directory, dictionaryName);
  const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!info) return [];
  if (!info.isFile() || info.size > dictionaryLimit)
    throw new Error("Не удалось прочитать словарь произношения.");
  return pronunciationDictionary.parse(JSON.parse(await readFile(path, "utf8")));
}

export async function writePronunciationDictionary(
  directory: string,
  entries: z.infer<typeof pronunciationDictionary>,
) {
  const contents = JSON.stringify(entries);
  if (Buffer.byteLength(contents) > dictionaryLimit)
    throw new Error("Словарь произношения слишком велик.");
  if (new Set(entries.map(({ word }) => word.toLowerCase())).size !== entries.length)
    throw new Error("Оставьте одно правило произношения для каждого слова.");
  if (!(await writeProjectFile(directory, dictionaryName, contents, undefined, true)))
    throw new Error("Словарь произношения уже сохраняется.");
  return entries;
}

export async function narrationPronunciation(folder: string) {
  const [studio, variant] = await Promise.all([
    readPronunciationDictionary(settingsDirectory()),
    readPronunciationDictionary(folder),
  ]);
  return [
    ...new Map([...studio, ...variant].map((entry) => [entry.word.toLowerCase(), entry])).values(),
  ];
}

async function fileSizes(directory: string): Promise<number> {
  if (!(await lstat(directory, { throwIfNoEntry: false }))?.isDirectory()) return 0;
  const entries = await readdir(directory, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  const sizes = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return fileSizes(path);
      if (!entry.isFile()) return 0;
      return (
        (
          await lstat(path).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== "ENOENT") throw error;
          })
        )?.size ?? 0
      );
    }),
  );
  return sizes.reduce((total, size) => total + size, 0);
}

export function registeredNarrationRoots() {
  const registry = variantRegistry();
  try {
    return registry
      .query<{ root: string }, []>("SELECT root FROM variants")
      .all()
      .map(({ root }) => root);
  } finally {
    registry.close();
  }
}

export async function narrationStorage() {
  const [samplesBytes, ...intermediate] = await Promise.all([
    fileSizes(join(settingsDirectory(), "narration-samples")),
    ...registeredNarrationRoots().map(async (root) => {
      if (!(await lstat(root, { throwIfNoEntry: false }))?.isDirectory()) return 0;
      const sizes = await Promise.all(
        ["jobs", "takes", "clips"].map((directory) => fileSizes(join(root, directory))),
      );
      return sizes.reduce((total, size) => total + size, 0);
    }),
  ]);
  return { samplesBytes, intermediateBytes: intermediate.reduce((total, size) => total + size, 0) };
}

export async function removeNarrationSamples(isActive: (file: string) => boolean) {
  const directory = join(settingsDirectory(), "narration-samples");
  const info = await lstat(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (info?.isDirectory()) {
    const entries = await readdir(directory, { withFileTypes: true });
    await Promise.all(
      entries
        .filter((entry) => entry.isFile() && /^[a-f0-9]{64}\.json$/.test(entry.name))
        .map(async ({ name }) => {
          const path = join(directory, name);
          if (!isActive(path)) await rm(path, { force: true });
        }),
    );
  }
}
