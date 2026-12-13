import { mkdir, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { narrationTurnPaths } from "../narration/persistence/editable-state";
import { digest, fileDigest } from "../narration/persistence/digests";
import {
  applyProjectFiles,
  readProjectBytes,
  type ProjectFileChange,
} from "../projects/file-transaction";
import { copyProjectFile, isProjectInput, projectPath } from "../projects/project-files";

type Snapshot = Map<string, { bytes?: Buffer; source?: string; digest: string }>;
export type TurnFile = ProjectFileChange;
const narrationAudioPath = /^assets\/narration\/([a-f0-9]{64})\.(mp3|wav)$/;

export async function collectFiles(folder: string, narration = false) {
  const files: Snapshot = new Map();
  async function visit(prefix: string) {
    const items = await readdir(join(folder, prefix), { withFileTypes: true });
    for (const entry of items) {
      if (!isProjectInput(entry.name) || entry.name.toLowerCase() === ".codex") continue;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile()) {
        const absolute = projectPath(folder, path);
        if (narrationAudioPath.test(path)) {
          files.set(path, { source: absolute, digest: await fileDigest(absolute) });
        } else {
          const bytes = await readFile(absolute);
          files.set(path, { bytes, digest: digest(bytes) });
        }
      }
    }
  }
  await visit("");
  if (narration) {
    for (const path of narrationTurnPaths) {
      const bytes = await readProjectBytes(folder, path);
      if (bytes !== null) files.set(path, { bytes, digest: digest(bytes) });
    }
  }
  return files;
}

export function filePrecondition(before: Snapshot, path: string): TurnFile {
  const bytes = before.get(path)?.bytes?.toString("base64") ?? null;
  return { path, before: bytes, after: bytes };
}

export function changedFiles(
  before: Snapshot,
  after: Snapshot,
  stagedAudio: ReadonlySet<string> = new Set(),
): TurnFile[] {
  return [...new Set([...before.keys(), ...after.keys()])].flatMap((path) => {
    const old = before.get(path);
    const next = after.get(path);
    if (old?.source || next?.source) {
      if (
        next &&
        old?.digest !== next.digest &&
        (!stagedAudio.has(path) || narrationAudioPath.exec(path)?.[1] !== next.digest)
      )
        throw new Error(`Сохранённая запись изменена в рабочей папке: ${path}`);
      return [];
    }
    return old?.digest === next?.digest
      ? []
      : [
          {
            path,
            before: old?.bytes?.toString("base64") ?? null,
            after: next?.bytes?.toString("base64") ?? null,
          },
        ];
  });
}

export async function prepareAgentWorkspace(folder: string, source: Snapshot) {
  await mkdir(folder, { recursive: true });
  const previous = await collectFiles(folder, true);
  for (const [path, entry] of previous) {
    if (entry.source && !source.has(path)) await rm(entry.source);
  }
  for (const [path, entry] of source) {
    if (entry.source && previous.get(path)?.digest !== entry.digest) {
      if (!(await copyProjectFile(folder, path, entry.source)))
        throw new Error(`Файл уже сохраняется: ${path}`);
    }
  }
  const editable = (snapshot: Snapshot): Snapshot =>
    new Map([...snapshot].filter(([, entry]) => !entry.source));
  return applyProjectFiles(folder, changedFiles(editable(previous), editable(source)));
}

export function applyFiles(
  folder: string,
  changes: TurnFile[],
  direction: "apply" | "undo",
  force = false,
) {
  return applyProjectFiles(
    folder,
    direction === "apply"
      ? changes
      : changes.map(({ path, before, after }) => ({ path, before: after, after: before })),
    { force },
  );
}
