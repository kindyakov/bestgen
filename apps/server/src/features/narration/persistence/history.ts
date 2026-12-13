import { lstat, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { copyProjectFile } from "../../projects/project-files";
import { removeAssemblyScratch } from "../audio/assembly";
import { copyVariantNarration } from "../providers/settings/variant";
import { copyReadyNarrationTakes } from "./takes";
import {
  registeredNarrationRoots,
  requireNarrationLock,
  trackNarrationStorage,
  tryNarrationLock,
  tryNarrationPreviewLock,
  type NarrationLock,
} from "./variant";
import { copyNarrationSelections } from "../takes/catalogue";
import { inProgress } from "./job-record";
import { jobLocation, saveJob, savedJobs, publishedAudio, findAssembledAudio } from "./jobs";

export async function copyNarrationVariant(
  source: string,
  destination: string,
  original: NarrationLock,
  capturedFiles: ReadonlySet<string>,
  activeJobId?: string,
) {
  await copyVariantNarration(source, destination);
  const jobs = await savedJobs(source);
  if (!jobs.length && !(await lstat(original.takesDirectory, { throwIfNoEntry: false }))) return;
  const duplicate = requireNarrationLock(destination);
  try {
    await copyReadyNarrationTakes(original, duplicate);
    await copyNarrationSelections(source, destination);
    for (const job of jobs) {
      if (
        job.kind === "clip" ||
        !job.assembled ||
        (inProgress.has(job.status) && job.id !== activeJobId)
      )
        continue;
      const audio = await findAssembledAudio(source, job);
      if (!audio) continue;
      const inSnapshot = job.publishedFile && capturedFiles.has(job.publishedFile);
      if (
        !inSnapshot &&
        !(await copyProjectFile(
          destination,
          `.bestgen-narration/jobs/${job.id}/${job.assembled.file}`,
          audio.path,
        ))
      )
        throw new Error("Не удалось скопировать дорожку озвучки варианта.");
      await saveJob(destination, { ...job, variantId: duplicate.variantId });
    }
    trackNarrationStorage(duplicate);
  } finally {
    duplicate.unlock();
  }
}

export async function clearCompletedNarrationIntermediates() {
  for (const root of registeredNarrationRoots()) {
    if (!(await lstat(root, { throwIfNoEntry: false }))?.isDirectory()) continue;
    const folder = dirname(root);
    const lock = tryNarrationLock(folder);
    if (!lock) continue;
    let releasePreview: (() => void) | undefined;
    try {
      releasePreview = tryNarrationPreviewLock(folder);
      if (!releasePreview) continue;
      for (const job of await savedJobs(folder)) {
        const directory = jobLocation(folder, job.id);
        await removeAssemblyScratch(directory);
        await rm(join(directory, "preview.wav"), { force: true });
        if (job.status !== "completed" || !job.assembled) continue;
        const path = join(directory, job.assembled.file);
        const published = await publishedAudio(folder, job);
        const duplicate = await lstat(path, { throwIfNoEntry: false });
        if (published && duplicate?.isFile() && duplicate.size === (await lstat(published)).size)
          await rm(path, { force: true });
      }
    } finally {
      releasePreview?.();
      lock.unlock();
    }
  }
}
