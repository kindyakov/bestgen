import assert from "node:assert/strict";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
export async function snapshot(root: string) {
  const files: Record<string, string> = {};
  for (const name of (await readdir(root, { recursive: true })).sort()) {
    const file = join(root, name);
    if ((await stat(file)).isFile())
      files[name] = new Bun.CryptoHasher("sha256")
        .update(await Bun.file(file).arrayBuffer())
        .digest("hex");
  }
  assert.ok(Object.keys(files).length);
  return files;
}
