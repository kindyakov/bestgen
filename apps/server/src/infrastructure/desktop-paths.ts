import { realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

// Both callers resolve the selected folder first, including Windows junctions.
export async function isInstallerFolder(root: string) {
  if (!process.env.BESTGEN_RUNTIME_DIR) return false;
  const runtime = await realpath(process.env.BESTGEN_RUNTIME_DIR);
  return [runtime, join(dirname(runtime), "runtime.installing")].some((reserved) => {
    const path = relative(reserved, root);
    return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
  });
}
