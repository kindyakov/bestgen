import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

export function digest(data: string | Uint8Array) {
  return createHash("sha256").update(data).digest("hex");
}

export async function fileDigest(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
