import { Database } from "bun:sqlite";

export function tryBeginImmediate(lock: Database) {
  try {
    lock.run("BEGIN IMMEDIATE");
    return true;
  } catch (error) {
    if ((error as { code?: string }).code !== "SQLITE_BUSY") throw error;
    return false;
  }
}

export async function withLocalFileLock<T>(
  path: string,
  busyMessage: string,
  operation: () => Promise<T>,
) {
  // A SQLite write lock spans both processes and is released on process exit.
  // The database holds only the lock.
  const lock = new Database(path);
  const deadline = performance.now() + 5_000;
  try {
    while (!tryBeginImmediate(lock)) {
      if (performance.now() >= deadline) throw new Error(busyMessage);
      await Bun.sleep(25);
    }
    return await operation();
  } finally {
    lock.close();
  }
}
