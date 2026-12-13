import { withLocalFileLock } from "../../../../infrastructure/local-file-lock";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
const temporarySettings = /^narration-settings-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.tmp$/;

export async function withSpeechSettingsLock<T>(directory: string, operation: () => Promise<T>) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return withLocalFileLock(
    join(directory, "narration-settings.lock"),
    "Настройки озвучки заняты. Повторите операцию.",
    async () => {
      // Files from interrupted atomic writes can contain the previous plaintext key.
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.isFile() && temporarySettings.test(entry.name)) {
          rmSync(join(directory, entry.name), { force: true });
        }
      }
      return await operation();
    },
  );
}
