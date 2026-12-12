import { createHash, randomUUID } from "node:crypto";
import { lstat, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import userFiles from "../../infrastructure/user-files.json";

export const briefFiles = {
  scenario: userFiles.scenario,
  design: userFiles.design,
  narration: userFiles.narration,
} as const;
export type BriefField = keyof typeof briefFiles;

export async function readBriefField(folder: string, field: BriefField) {
  const file = join(folder, briefFiles[field]);
  const stats = await lstat(file).catch((error) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (stats && !stats.isFile())
    throw new Error("Указанный документ проекта должен быть обычным файлом.");
  const text = stats ? await readFile(file, "utf8") : "";
  return { text, version: createHash("sha256").update(text).digest("hex") };
}

const pending = new Set<string>();

export async function saveBriefField(
  folder: string,
  field: BriefField,
  version: string,
  text: string,
) {
  const path = join(folder, briefFiles[field]);
  if (pending.has(path)) return undefined;
  pending.add(path);
  const temporary = join(folder, `.bestgen-document-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, text, { flag: "wx" });
    if ((await readBriefField(folder, field)).version !== version) return undefined;
    await rename(temporary, path);
    return readBriefField(folder, field);
  } finally {
    pending.delete(path);
    await rm(temporary, { force: true });
  }
}
