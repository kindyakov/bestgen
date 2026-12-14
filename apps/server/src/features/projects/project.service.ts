import { isTurnReceiptPath } from "../agent-turns/edits/turn-receipt";
import { pendingNarrationPath } from "../narration/persistence/pending";
import { isRecoverableProjectPath, recoverProjectFiles } from "./file-transaction";
import { narrationTurnPaths } from "../narration/persistence/editable-state";
import { createHash } from "node:crypto";
import { lstat, readFile, realpath, readdir, stat, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, parse } from "node:path";
import { isInstallerFolder } from "../../infrastructure/desktop-paths";
import userFiles from "../../infrastructure/user-files.json";
import { publishComposition, type CompositionSave } from "../compositions/composition-revisions";
import { briefFiles } from "../video-brief/brief.service";
import { isStyleReceiptPath } from "../video-brief/style-application";
import { isArchivedProjectFolder, parentProjectFolder } from "./project-files";
import { renderProjectTemplate, type ProjectTemplateId } from "./project-templates";
import { type ProjectTemplateConfig, TemplateInputError } from "./project-templates/fields";
import type { ProjectFormat } from "./starter-composition";

const composeError = "Не удалось подготовить композицию HyperFrames";
const openedProjects = new Map<string, { folder: string; name: string }>();
const projectLocks = new Set<string>();
export const defaultVariantName = "Основной";
export const variantNameFile = userFiles.variantName;

export function findProject(projectId: string) {
  return openedProjects.get(projectId);
}

export function tryLockProject(projectId: string) {
  if (projectLocks.has(projectId)) return undefined;
  projectLocks.add(projectId);
  return () => projectLocks.delete(projectId);
}

export function forgetProject(projectId: string) {
  openedProjects.delete(projectId);
}

export async function readVariantName(folder: string, fallback: string) {
  const file = join(folder, variantNameFile);
  const name = await lstat(file).then(
    (info) => (info.isFile() && info.size <= 1024 ? readFile(file, "utf8") : ""),
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return "";
    },
  );
  return name.trim() || fallback;
}

export function describeVariant(projectId: string, folder: string, name: string) {
  const child = projectVariant(folder);
  const projectName = child?.projectName ?? basename(folder);
  const projectNameWithVariant =
    child || name !== defaultVariantName ? `${projectName} — ${name}` : projectName;
  openedProjects.set(projectId, { name: projectNameWithVariant, folder });
  return {
    name: projectNameWithVariant,
    variant: { name, projectFolder: child?.projectFolder ?? folder, projectName },
  };
}

export function projectVariant(folder: string) {
  const projectFolder = parentProjectFolder(folder);
  if (projectFolder)
    return { name: basename(folder), projectFolder, projectName: basename(projectFolder) };
}

export class ProjectError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 422,
    message: string,
  ) {
    super(message);
  }
}

export function openSavedProject(
  folder: string,
  source: CompositionSave["source"],
  startedAt: number,
  finishedAt = performance.now(),
) {
  return openProject(folder, { save: { source, startedAt, finishedAt } });
}

export function recoverSavedProjectFiles(folder: string) {
  return recoverProjectFiles(
    folder,
    (path) =>
      isRecoverableProjectPath(path) ||
      narrationTurnPaths.includes(path) ||
      isTurnReceiptPath(path) ||
      isStyleReceiptPath(path) ||
      path === pendingNarrationPath,
  );
}

export async function openProject(
  input: string,
  {
    format = "9:16",
    template = "starter",
    templateConfig,
    save,
    refreshOnly = false,
  }: {
    format?: ProjectFormat;
    template?: ProjectTemplateId;
    templateConfig?: ProjectTemplateConfig;
    save?: CompositionSave;
    refreshOnly?: boolean;
  } = {},
) {
  if (
    !isAbsolute(input) ||
    (process.platform === "win32" && !/^(?:[a-z]:[\\/]|\\\\)/i.test(input))
  ) {
    throw new ProjectError(400, "Введите абсолютный путь к папке проекта.");
  }
  const root = await realpath(input).catch(() => undefined);
  if (!root || !(await stat(root)).isDirectory()) {
    throw new ProjectError(404, "Папка проекта не найдена или недоступна.");
  }
  if (await isInstallerFolder(root)) {
    throw new ProjectError(400, "Выберите папку проекта вне служебных папок Bestgen.");
  }
  if (isArchivedProjectFolder(root)) throw new ProjectError(404, "Вариант удалён из проекта.");
  if (parse(root).root === root) {
    throw new ProjectError(400, "Выберите папку проекта внутри диска.");
  }
  await recoverSavedProjectFiles(root);
  const index = join(root, "index.html");
  if (!refreshOnly && (await readdir(root)).length === 0) {
    try {
      await writeFile(index, await renderProjectTemplate(template, format, templateConfig), {
        flag: "wx",
      });
    } catch (error) {
      if (error instanceof TemplateInputError) throw new ProjectError(422, error.message);
      if (!error || typeof error !== "object" || !("code" in error) || error.code !== "EEXIST") {
        throw error;
      }
    }
  }
  const entry = await lstat(index).catch(() => undefined);
  if (!entry?.isFile()) {
    throw new ProjectError(
      409,
      "В папке нет index.html. Выберите папку проекта HyperFrames или пустую папку.",
    );
  }
  const projectId = createHash("sha256").update(root).digest("hex");
  try {
    if (!refreshOnly)
      await Promise.all(
        Object.values(briefFiles).map(async (name) => {
          try {
            await writeFile(join(root, name), "", { flag: "wx" });
          } catch (error) {
            if (!(error instanceof Error && "code" in error && error.code === "EEXIST"))
              throw error;
          }
        }),
      );
    const composition = await publishComposition(projectId, root, { save });
    const child = projectVariant(root);
    const name = await readVariantName(root, child?.name ?? defaultVariantName);
    if (isArchivedProjectFolder(root)) throw new ProjectError(404, "Вариант удалён из проекта.");
    const details = describeVariant(projectId, root, name);
    const variant = child || name !== defaultVariantName ? details.variant : undefined;
    return { projectId, name: details.name, folder: root, ...composition, variant };
  } catch (error) {
    if (error instanceof ProjectError) throw error;
    const detail = error instanceof Error ? `: ${error.message}` : ".";
    throw new ProjectError(422, `${composeError}${detail}`);
  }
}
