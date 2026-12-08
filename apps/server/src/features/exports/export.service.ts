import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderMp4 } from "@bestgen/hyperframes/render";
import { errorKind, logger } from "@bestgen/logging";

interface ExportJob {
  id: string;
  projectId: string;
  revision: string;
  filename: string;
  output: string;
  status: "queued" | "running" | "ready" | "failed";
  message?: string;
}

const jobs = new Map<string, ExportJob>();
let exportFolder: string | undefined;
let queue = Promise.resolve();
const log = logger("exports");

function outputDirectory() {
  if (!exportFolder) {
    const folder = mkdtempSync(join(tmpdir(), "bestgen-exports-"));
    process.once("exit", () => rmSync(folder, { recursive: true, force: true, maxRetries: 2 }));
    exportFolder = folder;
  }
  return exportFolder;
}

export function startExport(projectId: string, revision: string, name: string, snapshot: string) {
  const existing = [...jobs.values()].find(
    (job) => job.projectId === projectId && job.revision === revision && job.status !== "failed",
  );
  if (existing) return existing;
  const id = randomUUID();
  const job: ExportJob = {
    id,
    projectId,
    revision,
    filename: `${name}.mp4`,
    output: join(outputDirectory(), `${id}.mp4`),
    status: "queued",
  };
  jobs.set(id, job);
  const jobLog = log.child({ projectId, exportId: id });
  jobLog.info("export.queued");
  queue = queue.then(async () => {
    const started = performance.now();
    job.status = "running";
    jobLog.info("export.started");
    try {
      await renderMp4(snapshot, job.output);
      const output = Bun.file(job.output);
      if (!(await output.exists()) || output.size === 0)
        throw new Error("Рендер вернул пустой файл.");
      job.status = "ready";
      jobLog.info(
        { durationMs: Math.round(performance.now() - started), bytes: output.size },
        "export.ready",
      );
    } catch (error) {
      job.status = "failed";
      job.message = error instanceof Error ? error.message : "Сбой HyperFrames.";
      jobLog.error(
        { durationMs: Math.round(performance.now() - started), errorType: errorKind(error) },
        "export.failed",
      );
    }
  });
  return job;
}

export function findExport(id: string) {
  return jobs.get(id);
}

export function describeExport(job: ExportJob) {
  return {
    id: job.id,
    status: job.status,
    ...(job.message && { message: job.message }),
    ...(job.status === "ready" && { downloadUrl: `/api/bestgen/exports/${job.id}/download` }),
  };
}
