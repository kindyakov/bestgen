import { createHash } from "node:crypto";
import { lstat, realpath, readdir, stat, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, parse } from "node:path";
import { publishComposition, type CompositionSave } from "../compositions/composition-revisions";
import { briefFiles } from "../video-brief/brief.service";
import { type ProjectFormat, starterComposition } from "./starter-composition";

const composeError = "Не удалось подготовить композицию HyperFrames";
const openedProjects = new Map<string, { folder: string; name: string }>();

export function findProject(projectId: string) {
  return openedProjects.get(projectId);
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
  return openProject(folder, undefined, { source, startedAt, finishedAt });
}

export async function openProject(
  input: string,
  format: ProjectFormat = "9:16",
  save?: CompositionSave,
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
  if (parse(root).root === root) {
    throw new ProjectError(400, "Выберите папку проекта внутри диска.");
  }
  const index = join(root, "index.html");
  const entries = await readdir(root);
  if (entries.length === 0) {
    try {
      await writeFile(index, starterComposition(format), { flag: "wx" });
    } catch (error) {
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
    await Promise.all(
      Object.values(briefFiles).map(async (name) => {
        try {
          await writeFile(join(root, name), "", { flag: "wx" });
        } catch (error) {
          if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
        }
      }),
    );
    const composition = await publishComposition(projectId, root, { save });
    const project = { name: basename(root), folder: root };
    openedProjects.set(projectId, project);
    return { projectId, ...project, ...composition };
  } catch (error) {
    const detail = error instanceof Error ? `: ${error.message}` : ".";
    throw new ProjectError(422, `${composeError}${detail}`);
  }
}
