import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isSceneOnlyEdit, type locateEditableScene } from "@bestgen/hyperframes/editing";
import { compositionJob } from "../../narration/persistence/jobs";
import { validateNarrationTakeEdit } from "../../narration/takes/selection-edit";
import { writeProjectFile } from "../../projects/project-files";
import { estimateCaptions } from "../../narration/timing/captions";
import { retainNarrationClip, syncMascotAudio } from "../../narration/recording/publication";
import { pendingTurnChange } from "../../narration/persistence/pending";
import { digest } from "../../../infrastructure/digests";
import {
  narrationTurnPaths,
  validateNarrationTurnFile,
} from "../../narration/persistence/editable-state";
import { applyProjectFiles } from "../../projects/file-transaction";
import {
  readTurnReceipt,
  recoverableTurnFiles,
  turnFiles,
  turnReceiptChange,
  type TurnIdentity,
} from "./turn-receipt";
import { briefFiles } from "../../video-brief/brief.service";
import { validateTurnComposition } from "./turn-composition";
import {
  changedFiles,
  collectFiles,
  filePrecondition,
  prepareAgentWorkspace,
  type TurnFile,
} from "./turn-files";

type Publication = {
  projectId: string;
  turn: TurnIdentity;
  scene: ReturnType<typeof locateEditableScene>;
  signal: AbortSignal;
};

export async function publishTurnFiles(
  folder: string,
  entries: TurnFile[],
  {
    turn,
    preconditions = [],
    finalization = [],
    signal,
    composition,
  }: {
    turn?: TurnIdentity;
    preconditions?: TurnFile[];
    finalization?: TurnFile[];
    signal?: AbortSignal;
    composition: { projectId: string; workspace?: string };
  },
) {
  turnFiles.parse(entries);
  turnFiles.parse(preconditions);
  if (preconditions.some(({ before, after }) => before !== after))
    throw new Error("Условие публикации не может изменять файлы проекта.");
  const paths = [...entries, ...preconditions, ...finalization].map(({ path }) => path);
  if (new Set(paths).size !== paths.length)
    throw new Error("В правке несколько изменений одного файла.");
  for (const { path, after } of entries) {
    if (after !== null)
      validateNarrationTurnFile(path, Buffer.from(after, "base64").toString("utf8"));
  }
  await validateNarrationTakeEdit(folder, entries);
  await validateTurnComposition(folder, entries, composition, signal);
  const receipt =
    turn && entries.length
      ? [await turnReceiptChange(folder, turn.engine, { turn: turn.id, files: entries })]
      : [];
  const savingAt = performance.now();
  const conflicts = await applyProjectFiles(
    folder,
    [...entries, ...preconditions, ...receipt, ...finalization],
    {
      durable: true,
      signal,
    },
  );
  const savedAt = performance.now();
  if (conflicts.length)
    throw new Error(
      `Проект менялся во время запроса: ${conflicts.join(", ")}. Повторите команду, чтобы агент увидел актуальные файлы.`,
    );
  return { changed: entries.length > 0, savingAt, savedAt };
}

export async function beginTurnEdit(folder: string, workspace: string, includeNarration: boolean) {
  const before = await collectFiles(folder, includeNarration);
  const originalHtml = before.get("index.html")?.bytes?.toString("utf8");
  const captions = new Map<string, ReturnType<typeof estimateCaptions>>();
  const stagedAudio = new Set<string>();
  const changes = async () =>
    changedFiles(before, await collectFiles(workspace, includeNarration), stagedAudio);
  const preconditions = (entries: TurnFile[]) =>
    [briefFiles.narration, ...narrationTurnPaths]
      .filter(
        (path) =>
          (includeNarration || path === briefFiles.narration) &&
          !entries.some((entry) => entry.path === path),
      )
      .map((path) => filePrecondition(before, path));

  return {
    originalHtml,
    narrationDraft: {
      originalSource: originalHtml ?? "",
      originalTextVersion: digest(before.get(briefFiles.narration)?.bytes?.toString("utf8") ?? ""),
      changes,
      preconditions,
      async onStagedClip(file: string, text: string, duration: number) {
        await retainNarrationClip(workspace, folder, file);
        captions.set(file, estimateCaptions(text, duration));
        stagedAudio.add(file);
      },
      onStagedAudio(file: string) {
        stagedAudio.add(file);
      },
    },
    async prepareWorkspace() {
      if ((await prepareAgentWorkspace(workspace, before)).length)
        throw new Error("Рабочая папка агента изменилась во время подготовки.");
    },
    async publish({ projectId, turn, scene, signal }: Publication) {
      if (!scene && includeNarration && originalHtml !== undefined) {
        const html = await readFile(join(workspace, "index.html"), "utf8");
        if (html !== originalHtml) {
          const updated = await syncMascotAudio(workspace, html, captions);
          if (updated !== html && !(await writeProjectFile(workspace, "index.html", updated, html)))
            throw new Error("Композиция изменилась во время синхронизации Бестича.");
        }
      }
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
      const updatedHtml = entries.find(({ path }) => path === "index.html")?.after;
      const job = updatedHtml
        ? compositionJob(Buffer.from(updatedHtml, "base64").toString("utf8"))
        : undefined;
      const pending = job ? await pendingTurnChange(folder, turn, job) : undefined;
      return publishTurnFiles(folder, entries, {
        composition: { projectId, workspace },
        turn,
        finalization: pending ? [pending] : [],
        preconditions: stagedAudio.size ? preconditions(entries) : [],
        signal,
      });
    },
  };
}

export async function restoreTurnEdit(
  folder: string,
  directory: string,
  turn: TurnIdentity,
  force: boolean,
) {
  const receipt = await readTurnReceipt(folder, turn.engine);
  const entries =
    receipt === undefined
      ? recoverableTurnFiles.parse(
          JSON.parse(await readFile(join(directory, "turns", `${turn.id}.json`), "utf8")),
        )
      : receipt?.turn === turn.id
        ? receipt.files
        : undefined;
  if (!entries) throw new Error("Эта правка уже отменена или появилась более новая.");
  const clearing = await turnReceiptChange(folder, turn.engine, null);
  const savingAt = performance.now();
  const conflicts = await applyProjectFiles(
    folder,
    [
      ...entries.map(({ path, before, after }) => ({ path, before: after, after: before })),
      clearing,
    ],
    { force, durable: true },
  );
  return { conflicts, savingAt, savedAt: performance.now() };
}
