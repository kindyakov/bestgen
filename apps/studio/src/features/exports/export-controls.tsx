"use client";

import { Download, Film, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { beginExport, type ExportState, exportStatus } from "@/shared/api/exports";
import { ActionButton } from "@/shared/ui/action-button";

export function ExportControls({ projectId, revision }: { projectId: string; revision: string }) {
  const [job, setJob] = useState<ExportState>();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const jobsActive = job?.status === "running" || job?.status === "queued";

  useEffect(() => {
    if (!job || !jobsActive) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const status = await exportStatus(job.id);
        if (active) setJob(status);
      } catch (problem) {
        if (active) {
          setJob(undefined);
          setError(problem instanceof Error ? problem.message : "Сбой обновления экспорта.");
        }
      }
    }, 750);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [job, jobsActive]);

  async function run() {
    setStarting(true);
    setError("");
    try {
      setJob(await beginExport(projectId, revision));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Сбой экспорта.");
    } finally {
      setStarting(false);
    }
  }

  const failure = error || (job?.status === "failed" ? job.message : "");
  return (
    <div className="relative flex max-w-full flex-wrap items-center gap-2">
      {job?.downloadUrl ? (
        <a
          href={job.downloadUrl}
          className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-action px-3 text-sm font-medium text-white hover:bg-action-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-safe:transition-colors"
          download
        >
          <Download aria-hidden="true" className="size-4" /> Скачать MP4
        </a>
      ) : (
        <ActionButton intent="primary" disabled={starting || jobsActive} onClick={run}>
          {starting || jobsActive ? (
            <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          ) : (
            <Film aria-hidden="true" className="size-4" />
          )}
          {failure ? "Повторить экспорт" : "Экспорт MP4"}
        </ActionButton>
      )}
      {(starting || jobsActive) && (
        <span role="status" className="text-sm text-subtle">
          {job?.status === "running" ? "Рендерим видео…" : "Готовим экспорт…"}
        </span>
      )}
      {failure && (
        <p
          role="alert"
          className="max-h-24 max-w-md overflow-auto whitespace-pre-wrap text-xs text-danger"
        >
          {failure}
        </p>
      )}
    </div>
  );
}
