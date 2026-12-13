import { Database } from "bun:sqlite";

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
    for (;;) {
      try {
        lock.run("BEGIN IMMEDIATE");
        break;
      } catch (error) {
        if ((error as { code?: string }).code !== "SQLITE_BUSY") throw error;
        if (performance.now() >= deadline) throw new Error(busyMessage, { cause: error });
        await Bun.sleep(25);
      }
    }
    return await operation();
  } finally {
    lock.close();
  }
}
