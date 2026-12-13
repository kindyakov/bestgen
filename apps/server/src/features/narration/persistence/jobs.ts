import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { narrationTrack } from "@bestgen/hyperframes/editing";
import { projectPath, writeProjectFile } from "../../projects/project-files";
import { narrationId, narrationState } from "./variant";
import { storedJob, type StoredJob } from "./job-record";

export function jobLocation(folder: string, id: string) {
  narrationId.parse(id);
  return projectPath(folder, `.bestgen-narration/jobs/${id}`);
}

export function fragmentOptions(
  folder: string,
  { id, variantId, plan }: Pick<StoredJob, "id" | "variantId" | "plan">,
) {
  return {
    jobDirectory: jobLocation(folder, id),
    takesDirectory: narrationState(folder)!.takesDirectory,
    variantId,
    plan,
  };
}

export async function loadJob(folder: string, id: string): Promise<StoredJob | undefined> {
  const directory = jobLocation(folder, id);
  const info = await lstat(directory, { throwIfNoEntry: false });
  if (!info?.isDirectory()) return;
  const manifest = join(directory, "job.json");
  if (!(await lstat(manifest, { throwIfNoEntry: false }))?.isFile()) return;
  const job = storedJob.parse(JSON.parse(await readFile(manifest, "utf8")));
  if (job.id !== id) throw new Error("Идентификатор записи озвучки не совпадает.");
  return job;
}

export async function saveJob(folder: string, job: StoredJob) {
  if (
    !(await writeProjectFile(
      folder,
      `.bestgen-narration/jobs/${job.id}/job.json`,
      JSON.stringify(job),
      undefined,
      true,
    ))
  )
    throw new Error("Не удалось сохранить состояние озвучки.");
}

export async function savedJobs(folder: string) {
  const dir = narrationState(folder, false)?.jobsDirectory;
  if (!dir || !(await lstat(dir, { throwIfNoEntry: false }))?.isDirectory()) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  const jobs = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && narrationId.safeParse(entry.name).success)
      .map(({ name }) => loadJob(folder, name)),
  );
  return jobs
    .filter((job) => job !== undefined)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

export function compositionJob(source: string) {
  const recording = narrationTrack(source)?.recording;
  if (recording) {
    try {
      return storedJob.shape.id.optional().parse(JSON.parse(recording).jobId);
    } catch {
      // Older compositions and authored recording attributes can use another format.
    }
  }
}

export async function requireJob(folder: string, id: string) {
  const job = await loadJob(folder, id);
  if (!job) throw new Error("Запись озвучки не найдена.");
  return job;
}

export async function publishedAudio(folder: string, job: StoredJob) {
  if (!job.publishedFile) return;
  const path = projectPath(folder, job.publishedFile);
  if (!(await lstat(path, { throwIfNoEntry: false }))?.isFile()) return;
  return projectPath(await realpath(folder), await realpath(path));
}

export async function findAssembledAudio(folder: string, job: StoredJob) {
  if (!job.assembled) return;
  const { file, duration } = job.assembled;
  const published = await publishedAudio(folder, job);
  if (published) return { path: published, duration };
  const path = join(jobLocation(folder, job.id), file);
  if ((await lstat(path, { throwIfNoEntry: false }))?.isFile()) return { path, duration };
}
