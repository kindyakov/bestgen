import { createHash } from "node:crypto";
import { readFile, lstat, realpath, rm } from "node:fs/promises";
import { z } from "zod";
import { isProjectInput, projectPath, writeProjectFile } from "../projects/project-files";
import { narrationSelection } from "./speech-provider";

const pendingPath = ".bestgen-narration-pending.json";
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const projectFileName = z
  .string()
  .refine((path) =>
    path
      .split("/")
      .every(
        (part) =>
          part !== "" &&
          part !== "." &&
          part !== ".." &&
          !/[\\:]/.test(part) &&
          isProjectInput(part) &&
          part.toLowerCase() !== ".codex",
      ),
  );
const fileChange = z.object({
  path: projectFileName,
  before: z.string().nullable(),
  after: z.string().nullable(),
});
const recording = z.object({
  file: z.string().regex(/^assets\/narration\/[a-f0-9]{64}\.wav$/),
  duration: z.number().positive(),
  message: z.string(),
  textVersion: z.string(),
  sourceDigest: sha256,
  publishedDigest: sha256.optional(),
  jobId: z.uuid().optional(),
  settings: narrationSelection.optional(),
  cueStarts: z.array(z.tuple([z.string(), z.number().nonnegative()])).optional(),
  cuePhrases: z.array(z.tuple([z.string(), z.string()])).optional(),
  draft: z.object({ source: z.string(), changes: z.array(fileChange) }).optional(),
});
export type PendingNarration = z.infer<typeof recording>;
export const narrationRecordingLimit = 50 * 1024 * 1024;
export const pendingMessage = "Запись сохранена. Синхронизация по фразам ещё не завершена.";

export function digest(data: string | Uint8Array) {
  return createHash("sha256").update(data).digest("hex");
}

export async function savedNarration(folder: string, file: string) {
  return readFile(await savedNarrationPath(folder, file));
}

export async function savedNarrationPath(folder: string, file: string) {
  const path = projectPath(folder, file);
  const resolved = projectPath(await realpath(folder), await realpath(path));
  const info = await lstat(resolved);
  if (!info.isFile() || !info.size) throw new Error("Сохранённая аудиозапись недоступна.");
  return resolved;
}

export async function loadPendingNarration(folder: string, source: string) {
  let serialized: string;
  try {
    serialized = await readFile(projectPath(folder, pendingPath), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const pending = recording.parse(JSON.parse(serialized));
  if (pending.publishedDigest === digest(source)) return null;
  return pending;
}

export async function savePendingNarration(folder: string, pending: PendingNarration) {
  if (!(await writeProjectFile(folder, pendingPath, JSON.stringify(pending))))
    throw new Error("Не удалось сохранить состояние синхронизации озвучки.");
}

export async function clearPendingNarration(folder: string) {
  await rm(projectPath(folder, pendingPath), { force: true });
}
