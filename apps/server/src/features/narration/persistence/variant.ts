import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { z } from "zod";
import { tryBeginImmediate } from "../../../infrastructure/local-file-lock";
import {
  isArchivedProjectFolder,
  parentProjectFolder,
  projectPath,
} from "../../projects/project-files";
import { settingsDirectory } from "../providers/settings/studio";

const stateName = ".bestgen-narration";
const variantBusy = "Для этого варианта уже выполняется сборка озвучки.";

export const narrationId = z.uuid();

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

function beginImmediate(path: string) {
  const lock = database(path);
  try {
    if (tryBeginImmediate(lock)) return lock;
  } catch (error) {
    lock.close();
    throw error;
  }
  lock.close();
}

function variantLockPath(folder: string, operation: "assembly" | "preview") {
  if (parentProjectFolder(folder))
    return join(dirname(folder), `.bestgen-${operation}-${basename(folder)}.lock`);
}

export function tryNarrationPreviewLock(folder: string) {
  if (
    isArchivedProjectFolder(folder) ||
    !lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()
  )
    return;
  const external = variantLockPath(folder, "preview");
  const state = external ? undefined : narrationState(folder, false);
  const path = external ?? (state && join(state.root, "preview.lock"));
  const lock = path && beginImmediate(path);
  if (lock) return () => lock.close();
}

export function tryNarrationArchiveLock(folder: string) {
  const path = variantLockPath(folder, "assembly");
  if (!path) throw new Error("Архивировать можно только вариант проекта.");
  const guard = beginImmediate(path);
  if (!guard) return;
  let releasePreview: (() => void) | undefined;
  const unlock = () => {
    releasePreview?.();
    guard.close();
  };
  try {
    releasePreview = tryNarrationPreviewLock(folder);
    if (!releasePreview) {
      unlock();
      return;
    }
    const state = narrationState(folder, false);
    const lockPath = state && join(state.root, "assembly.lock");
    if (lockPath && lstatSync(lockPath, { throwIfNoEntry: false })) {
      const current = beginImmediate(lockPath);
      if (!current) {
        unlock();
        return;
      }
      current.close();
    }
    // Keep the guard outside the variant so rename can proceed on Windows.
    return unlock;
  } catch (error) {
    unlock();
    throw error;
  }
}

export function tryNarrationLock(folder: string) {
  const path = variantLockPath(folder, "assembly");
  const guard = path && beginImmediate(path);
  if (path && !guard) return;
  let lock: Database | undefined;
  const unlock = () => {
    lock?.close();
    if (guard) guard.close();
  };
  try {
    if (
      isArchivedProjectFolder(folder) ||
      (path && !lstatSync(folder, { throwIfNoEntry: false })?.isDirectory())
    ) {
      throw new Error("Вариант удалён из проекта.");
    }
    const state = narrationState(folder)!;
    lock = beginImmediate(join(state.root, "assembly.lock"));
    if (!lock) {
      unlock();
      return;
    }
    const newVariant = !lock.query("SELECT name FROM sqlite_schema WHERE name = 'variant'").get();
    if (newVariant) {
      lock.run("CREATE TABLE variant (id TEXT NOT NULL)");
      lock.run("INSERT INTO variant (id) VALUES (?)", [randomUUID()]);
      lock.run("COMMIT");
      if (!tryBeginImmediate(lock)) {
        unlock();
        return;
      }
    }
    const id = narrationId.parse(
      lock.query<{ id: string }, []>("SELECT id FROM variant").get()?.id,
    );
    return { ...state, variantId: id, unlock };
  } catch (error) {
    unlock();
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

export type NarrationLock = ReturnType<typeof requireNarrationLock>;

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
