import { projectFileUrl, type OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import { recognitionNotice } from "../recognition-notice";
import { RecordingCheck } from "./recording-check";
import type { useRecording } from "./use-recording";
import type { useNarrationJobs } from "../assembly/use-narration-jobs";

export function RecordingReview({
  review,
  project,
  jobs,
  cannotStart,
  rerecord,
}: {
  review: ReturnType<typeof useRecording>["review"];
  project: Pick<OpenProject, "revision" | "previewUrl">;
  jobs: ReturnType<typeof useNarrationJobs>;
  cannotStart: boolean;
  rerecord: (fragment?: string) => void;
}) {
  const { recording, transcript, transcribe, retryTiming, loadError, refreshRecording, pending } =
    review;
  const unfinished =
    recording?.pending?.jobId && jobs.jobs?.some((job) => job.id === recording.pending?.jobId)
      ? null
      : recording?.pending;
  const notice = recognitionNotice(unfinished?.recognitionProviders);

  return (
    <>
      {loadError && (
        <div className="sm:col-span-2 text-sm text-danger">
          <p role="alert">{loadError}</p>
          <ActionButton onClick={refreshRecording}>Обновить сведения о записи</ActionButton>
        </div>
      )}
      {unfinished && (
        <div className="grid gap-2 sm:col-span-2 border-t border-edge pt-3 text-sm">
          <p className="font-semibold">
            WAV сохранён отдельно · {unfinished.duration.toFixed(2)} с
          </p>
          <p className="text-subtle">
            {unfinished.message} Синхронизацию можно повторить без нового синтеза. {notice}
          </p>
          <audio
            aria-label="Запись без синхронизации"
            controls
            preload="none"
            className="w-full"
            src={projectFileUrl(project.previewUrl, unfinished.file)}
          />
          <ActionButton
            className="justify-self-start"
            disabled={Boolean(pending) || jobs.active}
            data-agent-confirm={notice}
            onClick={retryTiming}
          >
            Повторить синхронизацию
          </ActionButton>
        </div>
      )}
      {recording && (recording.hasTranscript || recording.canTranscribe) && (
        <RecordingCheck
          key={project.revision + recording.source}
          recording={recording}
          previewUrl={project.previewUrl}
          transcript={transcript}
          disabled={Boolean(cannotStart)}
          check={transcribe}
          rerecord={rerecord}
        />
      )}
    </>
  );
}
