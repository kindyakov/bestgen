import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import { exportStatus, type ExportState } from "@/shared/api/exports";

export function useChatExport(exportId: string | undefined, onError: (message: string) => void) {
  const [exportJob, setExportJob] = useState<ExportState>();
  const result = exportJob?.id === exportId ? exportJob : undefined;

  useEffect(() => {
    if (!exportId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refreshExport(id: string) {
      try {
        const job = await exportStatus(id);
        if (!active) return;
        setExportJob(job);
        if (job.status === "queued" || job.status === "running")
          timer = setTimeout(() => void refreshExport(id), 750);
      } catch (failure) {
        if (active) onError(failure instanceof Error ? failure.message : "Сбой экспорта.");
      }
    }
    void refreshExport(exportId);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [exportId, onError]);

  return { result, clear: () => setExportJob(undefined) };
}

export function ChatExportStatus({ result }: { result?: ExportState }) {
  return (
    <>
      {result?.downloadUrl && (
        <a
          className="inline-flex items-center gap-2 rounded-md bg-action px-3 py-2 text-sm font-semibold text-on-action hover:bg-action-hover focus-visible:outline-2 focus-visible:outline-focus"
          href={result.downloadUrl}
          download
        >
          <Download aria-hidden="true" className="size-4" /> Скачать MP4
        </a>
      )}
      {(result?.status === "running" || result?.status === "queued") && (
        <p role="status" className="text-sm text-subtle">
          Экспортируем видео…
        </p>
      )}
      {result?.status === "failed" && (
        <p role="alert" className="max-h-24 overflow-auto text-sm text-danger">
          {result.message}
        </p>
      )}
    </>
  );
}
