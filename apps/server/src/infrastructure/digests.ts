import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

export function digest(data: string | Uint8Array) {
  return createHash("sha256").update(data).digest("hex");
}

export async function fileDigest(path: string, highWaterMark?: number) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path, { highWaterMark })) hash.update(chunk);
  return hash.digest("hex");
}
