import { Database } from "bun:sqlite";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const temporarySettings = /^narration-settings-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.tmp$/;

export async function withSpeechSettingsLock<T>(directory: string, operation: () => Promise<T>) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  // SQLite serializes settings changes across Studio processes and releases the
  // lock on exit. The database never stores settings or credentials.
  const lock = new Database(join(directory, "narration-settings.lock"));
  const deadline = performance.now() + 5_000;
  try {
    for (;;) {
      try {
        lock.run("BEGIN IMMEDIATE");
        break;
      } catch (error) {
        if ((error as { code?: string }).code !== "SQLITE_BUSY") throw error;
        if (performance.now() >= deadline)
          throw new Error("Настройки озвучки заняты. Повторите операцию.", { cause: error });
        await Bun.sleep(25);
      }
    }

    // Files from interrupted atomic writes can contain the previous plaintext key.
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isFile() && temporarySettings.test(entry.name)) {
        rmSync(join(directory, entry.name), { force: true });
      }
    }
    return await operation();
  } finally {
    lock.close();
  }
}
