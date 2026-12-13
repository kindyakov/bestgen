import { rename } from "node:fs/promises";

export async function renameFile(source: string, destination: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(source, destination);
      return;
    } catch (error) {
      if (
        process.platform !== "win32" ||
        attempt === 5 ||
        !["EBUSY", "EACCES", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "")
      )
        throw error;
      // On Windows a reader can temporarily prevent replacing the existing file.
      await Bun.sleep(8 * 2 ** attempt);
    }
  }
}
