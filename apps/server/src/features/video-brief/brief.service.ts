import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import userFiles from "../../infrastructure/user-files.json";
import { withProjectFileMutation } from "../projects/file-transaction";
import { writeProjectFile } from "../projects/project-files";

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

export async function saveBriefField(
  folder: string,
  field: BriefField,
  version: string,
  text: string,
) {
  return withProjectFileMutation(folder, async () => {
    const current = await readBriefField(folder, field);
    if (current.version !== version) return;
    if (!(await writeProjectFile(folder, briefFiles[field], text))) return;
    return readBriefField(folder, field);
  });
}
