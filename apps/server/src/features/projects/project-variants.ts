import { randomUUID } from "node:crypto";
import { copyFile, lstat, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { compositionSize } from "@bestgen/hyperframes/editing";
import userFiles from "../../infrastructure/user-files.json";
import { compositionSnapshot, publishComposition } from "../compositions/composition-revisions";
import { compositionJob } from "../narration/persistence/jobs";
import { withProjectFileMutation } from "./file-transaction";
import { copyNarrationVariant } from "../narration/persistence/history";
import { tryNarrationArchiveLock, tryNarrationLock } from "../narration/persistence/variant";
import {
  archiveProjectFolder,
  isProjectInput,
  projectPath,
  projectVariantsDirectory,
  writeProjectFile,
} from "./project-files";
import {
  defaultVariantName,
  describeVariant,
  findProject,
  forgetProject,
  openProject,
  recoverSavedProjectFiles,
  ProjectError,
  projectVariant,
  readVariantName,
  tryLockProject,
  variantNameFile,
} from "./project.service";
import type { ProjectFormat } from "./starter-composition";
import { renderProjectTemplate, type ProjectTemplateId } from "./project-templates";
import { TemplateInputError, type ProjectTemplateConfig } from "./project-templates/fields";

const reservedName = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;
const changingVariants = new Set<string>();

async function fileInfo(path: string) {
  return lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
}

async function variantStorage(
  projectFolder: string,
  create = false,
  directory = projectVariantsDirectory,
) {
  const storage = join(projectFolder, userFiles.variants);
  const variants = join(storage, directory);
  for (const path of [storage, variants]) {
    if (create) {
      await mkdir(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
      });
    }
    const info = await fileInfo(path);
    if (!info) return undefined;
    if (!info.isDirectory()) throw new ProjectError(409, "Папка вариантов проекта недоступна.");
  }
  return variants;
}

async function variantProject(projectId: string) {
  const project = findProject(projectId);
  if (!project) throw new ProjectError(404, "Проект не найден.");
  const projectFolder = projectVariant(project.folder)?.projectFolder ?? project.folder;
  if (!(await fileInfo(join(projectFolder, "index.html")))?.isFile()) {
    throw new ProjectError(404, "Основной ролик проекта не найден.");
  }
  return { project, projectFolder };
}

export async function listProjectVariants(projectId: string) {
  const { projectFolder } = await variantProject(projectId);
  const variants = await variantsIn(projectFolder);
  return {
    variants: await Promise.all(
      variants.map(async (variant) => {
        try {
          const { width, height } = compositionSize(
            await readFile(join(variant.folder, "index.html"), "utf8"),
          );
          if (
            !Number.isSafeInteger(width) ||
            !Number.isSafeInteger(height) ||
            width <= 0 ||
            height <= 0
          )
            return variant;
          let a = width;
          let b = height;
          while (b) [a, b] = [b, a % b];
          return { ...variant, format: `${width / a}:${height / a}` };
        } catch {
          return variant;
        }
      }),
    ),
  };
}

async function variantsIn(projectFolder: string) {
  const main = {
    name: await readVariantName(projectFolder, defaultVariantName),
    folder: projectFolder,
  };
  const variants: { name: string; folder: string }[] = [];
  const storage = await variantStorage(projectFolder);
  if (!storage) return [main];
  const entries = await readdir(storage, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const folder = join(storage, entry.name);
    if ((await fileInfo(join(folder, "index.html")))?.isFile())
      variants.push({ name: await readVariantName(folder, entry.name), folder });
  }
  variants.sort((left, right) => left.name.localeCompare(right.name, "ru", { numeric: true }));
  return [main, ...variants];
}

function parseVariantName(value: string, main = false) {
  const name = value.trim();
  if (
    !name ||
    name.length > 72 ||
    name.endsWith(".") ||
    /[<>:"/\\|?*\p{Cc}]/u.test(name) ||
    reservedName.test(name) ||
    !isProjectInput(name) ||
    (!main && name.toLowerCase() === defaultVariantName.toLowerCase())
  ) {
    throw new ProjectError(
      400,
      "Укажите другое название варианта без символов, запрещённых в именах папок.",
    );
  }
  return name;
}

async function changeVariants<T>(
  projectId: string,
  run: (source: Awaited<ReturnType<typeof variantProject>>) => Promise<T>,
) {
  const source = await variantProject(projectId);
  if (changingVariants.has(source.projectFolder)) {
    throw new ProjectError(409, "Подождите завершения текущего действия с вариантом.");
  }
  changingVariants.add(source.projectFolder);
  try {
    return await run(source);
  } finally {
    changingVariants.delete(source.projectFolder);
  }
}

async function ensureUniqueName(projectFolder: string, name: string, exceptFolder?: string) {
  const variants = await variantsIn(projectFolder);
  if (
    variants.some(
      (variant) =>
        variant.folder !== exceptFolder && variant.name.toLowerCase() === name.toLowerCase(),
    )
  ) {
    throw new ProjectError(409, "Вариант с таким названием уже есть.");
  }
}

async function saveVariantName(folder: string, name: string) {
  if (!(await writeProjectFile(folder, variantNameFile, name))) {
    throw new ProjectError(409, "Не удалось сохранить название варианта.");
  }
}

async function duplicateVariant(projectId: string, source: string, destination: string) {
  await recoverSavedProjectFiles(source);
  const original = tryNarrationLock(source);
  if (!original) throw new ProjectError(409, "Дождитесь завершения активной сборки озвучки.");
  const { snapshot, files, html } = await withProjectFileMutation(source, async () => {
    const { revision, files } = await publishComposition(projectId, source);
    const snapshot = compositionSnapshot(projectId, revision);
    if (!snapshot) throw new ProjectError(409, "Не удалось подготовить копию текущего ролика.");
    const html = await readFile(join(snapshot, "index.html"));
    await copyNarrationVariant(
      source,
      destination,
      original,
      new Set(files),
      compositionJob(html.toString("utf8")),
    );
    return { snapshot, files, html };
  }).finally(original.unlock);
  for (const file of files) {
    if (file === "index.html") continue;
    const target = projectPath(destination, file);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(projectPath(snapshot, file), target);
  }
  return html;
}

export function createProjectVariant(
  projectId: string,
  input: {
    name: string;
    mode: "new" | "duplicate";
    format?: ProjectFormat;
    template?: ProjectTemplateId;
    templateConfig?: ProjectTemplateConfig;
  },
) {
  const name = parseVariantName(input.name);
  return changeVariants(projectId, async ({ project, projectFolder }) => {
    await ensureUniqueName(projectFolder, name);
    const storage = await variantStorage(projectFolder, true);
    if (!storage) throw new ProjectError(409, "Папка вариантов проекта недоступна.");
    const folder = projectPath(storage, randomUUID());
    await mkdir(folder);
    try {
      await saveVariantName(folder, name);
      const html =
        input.mode === "duplicate"
          ? await duplicateVariant(projectId, project.folder, folder)
          : await renderProjectTemplate(
              input.template ?? "starter",
              input.format ?? "9:16",
              input.templateConfig,
            );
      if (!(await writeProjectFile(folder, "index.html", html))) {
        throw new ProjectError(409, "Не удалось сохранить композицию варианта.");
      }
      return await openProject(folder);
    } catch (error) {
      await rm(folder, { recursive: true, force: true, maxRetries: 2 });
      if (error instanceof TemplateInputError) throw new ProjectError(422, error.message);
      throw error;
    }
  });
}

export function renameProjectVariant(projectId: string, value: string) {
  return changeVariants(projectId, async ({ project, projectFolder }) => {
    const name = parseVariantName(value, project.folder === projectFolder);
    await ensureUniqueName(projectFolder, name, project.folder);
    if (!(await fileInfo(join(project.folder, "index.html")))?.isFile()) {
      throw new ProjectError(404, "Вариант не найден.");
    }
    await saveVariantName(project.folder, name);
    return describeVariant(projectId, project.folder, name);
  });
}

export function deleteProjectVariant(projectId: string) {
  return changeVariants(projectId, async ({ project, projectFolder }) => {
    if (project.folder === projectFolder) {
      throw new ProjectError(409, "Основной ролик нельзя удалить из проекта.");
    }
    const unlock = tryLockProject(projectId);
    if (!unlock) throw new ProjectError(409, "Дождитесь завершения активной правки агента.");
    try {
      const storage = await variantStorage(projectFolder);
      if (
        !storage ||
        dirname(project.folder) !== storage ||
        !(await fileInfo(join(project.folder, "index.html")))?.isFile()
      ) {
        throw new ProjectError(404, "Вариант не найден.");
      }
      const main = await openProject(projectFolder);
      const archive = await variantStorage(projectFolder, true, "deleted-variants");
      if (!archive) throw new ProjectError(409, "Архив проекта недоступен.");
      const originalPath = projectPath(archive, basename(project.folder));
      const destination = (await fileInfo(originalPath))
        ? projectPath(archive, randomUUID())
        : originalPath;
      const unlockNarration = tryNarrationArchiveLock(project.folder);
      if (!unlockNarration) {
        throw new ProjectError(409, "Дождитесь завершения активной сборки озвучки.");
      }
      try {
        if (!(await archiveProjectFolder(project.folder, destination))) {
          throw new ProjectError(409, "Вариант сейчас сохраняется. Повторите удаление.");
        }
      } finally {
        unlockNarration();
      }
      forgetProject(projectId);
      return main;
    } finally {
      unlock();
    }
  });
}
