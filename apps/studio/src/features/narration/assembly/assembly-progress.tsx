import { ActionButton } from "@/shared/ui/action-button";
import { JobPanel } from "./job-panel";
import type { useAssembly } from "./use-assembly";
import { running, type useNarrationJobs } from "./use-narration-jobs";

export function AssemblyProgress({
  state,
  jobs,
  path,
  speakerBusy,
  pending,
  showFragments,
  editText,
}: {
  state: ReturnType<typeof useAssembly>;
  jobs: ReturnType<typeof useNarrationJobs>;
  path: string;
  speakerBusy: boolean;
  pending: string;
  showFragments: () => void;
  editText: () => void;
}) {
  const { plan, planRef, force, cannotStart, start, cancel, changeJob, prepare, durationRef } =
    state;
  return (
    <>
      {jobs.error && (
        <div className="sm:col-span-2">
          <p role="alert" className="text-danger">
            {jobs.error}
          </p>
          <ActionButton onClick={jobs.reload}>Обновить список сборок</ActionButton>
        </div>
      )}
      {plan && (
        <div ref={planRef} className="grid gap-2 sm:col-span-2 border-t border-edge pt-3 text-sm">
          <p className="font-semibold">
            {force ? "Новый дубль" : "Озвучка"} по сохранённому тексту · {plan.characters} знаков
          </p>
          <p>
            Готово {plan.readyFragments} из {plan.totalFragments} · новых {plan.newFragments}
          </p>
          {plan.newFragments > 0 && (
            <p className="text-subtle">
              Синтез новых фрагментов расходует квоту провайдера и может быть платным.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <ActionButton
              intent="primary"
              data-agent-confirm={plan.newFragments ? "Возможна оплата синтеза" : undefined}
              disabled={cannotStart}
              onClick={start}
            >
              Запустить озвучку
            </ActionButton>
            <ActionButton onClick={cancel}>Отмена</ActionButton>
          </div>
        </div>
      )}
      {jobs.jobs?.map((job) => {
        const panel = (
          <JobPanel
            key={job.id}
            job={job}
            path={path + "/jobs"}
            disabled={
              (job.status === "stale" && speakerBusy) ||
              Boolean(pending) ||
              Boolean(jobs.active && !running(job))
            }
            showFragments={showFragments}
            editText={editText}
            changeDuration={() => {
              durationRef.current?.focus();
              durationRef.current?.select();
            }}
            run={(action, options) => changeJob(job.id, action, options)}
            prepare={() => prepare()}
          />
        );
        return job.status === "completed" ? (
          <details key={job.id} className="sm:col-span-2 text-sm">
            <summary className="cursor-pointer">
              {job.fragment ? "Дубль" : job.kind === "clip" ? "Реплика из чата" : "Дорожка"} ·{" "}
              {job.duration.toFixed(1)} с · {new Date(job.createdAt).toLocaleString("ru-RU")}
            </summary>
            {panel}
          </details>
        ) : (
          panel
        );
      })}
    </>
  );
}
