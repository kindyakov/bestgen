import { lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { settingsDirectory } from "../providers/settings/studio";
import { registeredNarrationRoots } from "./variant";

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
