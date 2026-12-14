import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishComposition } from "../../compositions/composition-revisions";
import { applyProjectFiles, type ProjectFileChange } from "../../projects/file-transaction";
import { collectFiles, prepareAgentWorkspace } from "./turn-files";

export async function validateTurnComposition(
  folder: string,
  entries: ProjectFileChange[],
  { projectId, workspace }: { projectId: string; workspace?: string },
  signal?: AbortSignal,
) {
  if (!entries.length) return;
  if (entries.some(({ path, after }) => path === "index.html" && after === null))
    throw new Error("Агент удалил index.html. Правки в проект не применены.");
  signal?.throwIfAborted();
  if (workspace) {
    await publishComposition(projectId, workspace, { validation: true });
    return;
  }
  const stage = await mkdtemp(join(tmpdir(), "bestgen-recovered-turn-"));
  try {
    const snapshot = await collectFiles(folder, true);
    await prepareAgentWorkspace(stage, snapshot);
    const conflicts = await applyProjectFiles(stage, entries, { signal });
    if (conflicts.length)
      throw new Error(`Проект изменился после синтеза: ${conflicts.join(", ")}.`);
    await publishComposition(projectId, stage, { validation: true });
  } finally {
    await rm(stage, { recursive: true, force: true, maxRetries: 2 });
  }
}
