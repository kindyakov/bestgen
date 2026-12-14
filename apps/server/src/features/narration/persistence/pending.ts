import { readFile, lstat, realpath, rm } from "node:fs/promises";
import { z } from "zod";
import { projectPath, writeProjectFile } from "../../projects/project-files";
import { narrationSelection } from "../providers/settings/studio";
import { digest } from "../../../infrastructure/digests";
import { narrationTurnPaths } from "./editable-state";
import {
  fileContents,
  isEditableProjectPath,
  withProjectFileMutation,
} from "../../projects/file-transaction";
import { turnIdentity, type TurnIdentity } from "../../agent-turns/edits/turn-receipt";
export const pendingNarrationPath = ".bestgen-narration-pending.json";
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const projectFileName = z
  .string()
  .refine((path) => isEditableProjectPath(path) || narrationTurnPaths.includes(path));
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
  draft: z
    .object({
      source: z.string(),
      changes: z.array(fileChange),
      preconditions: z.array(fileChange).optional(),
      turn: turnIdentity.optional(),
    })
    .optional(),
});
export type PendingNarration = z.infer<typeof recording>;
export const narrationRecordingLimit = 50 * 1024 * 1024;
export const pendingMessage = "Запись сохранена. Синхронизация по фразам ещё не завершена.";

export async function savedNarrationPath(folder: string, file: string) {
  const path = projectPath(folder, file);
  const resolved = projectPath(await realpath(folder), await realpath(path));
  const info = await lstat(resolved);
  if (!info.isFile() || !info.size) throw new Error("Сохранённая аудиозапись недоступна.");
  return resolved;
}

async function readPendingNarration(folder: string) {
  let serialized: string;
  try {
    serialized = await readFile(projectPath(folder, pendingNarrationPath), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  return recording.parse(JSON.parse(serialized));
}

export async function loadPendingNarration(folder: string, source: string) {
  const pending = await readPendingNarration(folder);
  if (pending && !pending.draft && pending.publishedDigest === digest(source)) return null;
  return pending;
}

export async function savePendingNarration(folder: string, pending: PendingNarration) {
  if (
    !(await withProjectFileMutation(folder, () =>
      writeProjectFile(folder, pendingNarrationPath, JSON.stringify(pending), undefined, true),
    ))
  )
    throw new Error("Не удалось сохранить состояние синхронизации озвучки.");
}

export async function clearPendingNarration(folder: string) {
  await withProjectFileMutation(folder, () =>
    rm(projectPath(folder, pendingNarrationPath), { force: true }),
  );
}

export async function pendingTurnChange(
  folder: string,
  turn?: TurnIdentity,
  publishedJob?: string,
) {
  const before = await fileContents(folder, pendingNarrationPath);
  if (before === null) return;
  const pending = recording.parse(JSON.parse(Buffer.from(before, "base64").toString("utf8")));
  if (!pending.draft || (publishedJob && publishedJob !== pending.jobId)) return;
  const owner = pending.draft.turn;
  if (turn && (owner?.id !== turn.id || owner.engine !== turn.engine)) return;
  return { path: pendingNarrationPath, before, after: null };
}
