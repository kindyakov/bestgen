import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isSceneOnlyEdit, type locateEditableScene } from "@bestgen/hyperframes/editing";
import { publishComposition } from "../compositions/composition-revisions";
import { digest } from "../narration/persistence/digests";
import { writeProjectFile } from "../projects/project-files";
import { briefFiles } from "../video-brief/brief.service";
import {
  applyFiles,
  changedFiles,
  collectFiles,
  filePrecondition,
  narrationTurnPaths,
  prepareAgentWorkspace,
  type TurnFile,
} from "./turn-files";

type Publication = {
  projectId: string;
  directory: string;
  turn: string;
  scene: ReturnType<typeof locateEditableScene>;
  signal: AbortSignal;
};

function undoFile(turn: string) {
  return `turns/${turn}.json`;
}

export async function beginTurnEdit(folder: string, workspace: string, includeNarration: boolean) {
  const before = await collectFiles(folder, includeNarration);
  const originalHtml = before.get("index.html")?.bytes.toString("utf8");
  const stagedAudio = new Set<string>();
  const changes = async () =>
    changedFiles(before, await collectFiles(workspace, includeNarration), stagedAudio);

  return {
    originalHtml,
    narrationDraft: {
      originalSource: originalHtml ?? "",
      originalTextVersion: digest(before.get(briefFiles.narration)?.bytes.toString("utf8") ?? ""),
      changes,
      onStagedAudio(file: string) {
        stagedAudio.add(file);
      },
    },
    async prepareWorkspace() {
      if ((await prepareAgentWorkspace(workspace, before)).length)
        throw new Error("Рабочая папка агента изменилась во время подготовки.");
    },
    async publish({ projectId, directory, turn, scene, signal }: Publication) {
      const entries = await changes();
      if (
        scene &&
        originalHtml !== undefined &&
        entries.some(
          (entry) =>
            entry.path !== "index.html" ||
            entry.after === null ||
            !isSceneOnlyEdit(
              originalHtml,
              Buffer.from(entry.after, "base64").toString("utf8"),
              scene,
            ),
        )
      ) {
        throw new Error("Агент вышел за пределы выбранной сцены. Правка отклонена.");
      }
      if (entries.length) {
        if (entries.some((entry) => entry.path === "index.html" && entry.after === null))
          throw new Error("Агент удалил index.html. Правки в проект не применены.");
        await publishComposition(projectId, workspace, { validation: true });
        await mkdir(join(directory, "turns"), { recursive: true });
        if (!(await writeProjectFile(directory, undoFile(turn), JSON.stringify(entries))))
          throw new Error("Не удалось подготовить отмену правки.");
      }
      const preconditions = stagedAudio.size
        ? [briefFiles.narration, ...narrationTurnPaths]
            .filter(
              (path) =>
                (includeNarration || path === briefFiles.narration) &&
                !entries.some((entry) => entry.path === path),
            )
            .map((path) => filePrecondition(before, path))
        : [];
      const savingAt = performance.now();
      const conflicts = await applyFiles(
        folder,
        [...entries, ...preconditions],
        "apply",
        false,
        signal,
      );
      const savedAt = performance.now();
      if (conflicts.length)
        throw new Error(
          `Проект менялся во время запроса: ${conflicts.join(", ")}. Повторите команду, чтобы агент увидел актуальные файлы.`,
        );
      return { changed: entries.length > 0, savingAt, savedAt };
    },
  };
}

export async function restoreTurnEdit(
  folder: string,
  directory: string,
  turn: string,
  force: boolean,
) {
  const entries = JSON.parse(await readFile(join(directory, undoFile(turn)), "utf8")) as TurnFile[];
  const savingAt = performance.now();
  const conflicts = await applyFiles(folder, entries, "undo", force);
  return { conflicts, savingAt, savedAt: performance.now() };
}
