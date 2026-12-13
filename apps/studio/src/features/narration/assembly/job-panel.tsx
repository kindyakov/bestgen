import { Progress, ProgressTrack, ProgressIndicator } from "@ui-sdk/react/progress";
import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import { recognitionNotice } from "../recognition-notice";
import { running, stages, type Job, type ResumeOptions } from "./use-narration-jobs";

export function JobPanel({
  showFragments,
  editText,
  changeDuration,
  job,
  path,
  disabled,
  prepare,
  run,
}: {
  showFragments: () => void;
  editText: () => void;
  changeDuration: () => void;
  job: Job;
  path: string;
  disabled: boolean;
  prepare: () => void;
  run: (action: "apply" | "cancel" | "resume" | "delete", options?: ResumeOptions) => void;
}) {
  const [prompt, setPrompt] = useState(false);
  const [declined, setDeclined] = useState(false);
  const { fit, pauseIssue, timingIssue } = job;
  const decision = job.status === "failed" && (fit || pauseIssue || timingIssue);
  const [deleting, setDeleting] = useState(false);
  const active = running(job);
  useEffect(() => {
    if (active || job.deletionBlocked) setDeleting(false);
  }, [active, job.deletionBlocked]);
  const notice = recognitionNotice(job.recognitionProviders);
  const allowRecognition = Boolean(job.recognitionProviders?.length);
  const stage = active && job.cancelling ? "Останавливаем озвучку" : stages[job.status];
  return (
    <section
      className="sm:col-span-2 grid gap-2 border-t border-edge pt-3 text-sm"
      aria-label={stage}
    >
      <div className="flex flex-wrap items-center gap-2">
        {active && <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />}
        <strong>
          {job.fragment ? "Дубль · " : job.kind === "clip" ? "Реплика из чата · " : ""}
          {stage}
        </strong>
        <time className="text-xs text-subtle" dateTime={job.createdAt}>
          {new Date(job.createdAt).toLocaleString("ru-RU")}
        </time>
      </div>
      <p role="status" className="tabular-nums">
        Готово {job.readyFragments} из {job.totalFragments} · {job.duration.toFixed(1)} с
      </p>
      {active && (
        <Progress
          aria-label={stage}
          value={job.status === "synthesizing" ? job.readyFragments : null}
          max={job.totalFragments || 1}
        >
          <ProgressTrack className="block h-1.5 overflow-hidden rounded-full bg-raised">
            <ProgressIndicator className="block h-full bg-focus motion-safe:data-indeterminate:animate-pulse" />
          </ProgressTrack>
        </Progress>
      )}
      {job.message && <p className="wrap-anywhere text-subtle">{job.message}</p>}
      {active && (
        <p className="text-subtle">
          Можно закрыть окно или перейти к другому проекту. Студия сообщит о завершении.
        </p>
      )}
      {job.kind === "clip" && (
        <p>
          {job.fragment
            ? "Выберите дубль во вкладке «Фрагменты» и соберите дорожку."
            : job.status === "completed"
              ? "Попросите агента в чате использовать готовую реплику."
              : "Сборка отдельной реплики не заменит общую дорожку."}
        </p>
      )}
      {job.kind !== "clip" && job.status === "stale" && (
        <p>
          Текст или настройки изменились. Можно подключить прежнюю запись или озвучить изменения.
        </p>
      )}
      {job.status === "uncertain" && (
        <p className="text-danger" role="alert">
          Возможно повторное списание. Проверьте расходы у провайдера перед повтором запроса.
        </p>
      )}
      {!decision && (job.status === "failed" || job.status === "cancelled") && (
        <p className="text-subtle">
          При продолжении используем текст и настройки на момент запуска. Синтез недостающих
          фрагментов может быть платным.
        </p>
      )}
      {decision && (
        <>
          <p>
            Запись сохранена целиком.{" "}
            {fit &&
              "Увеличьте хронометраж, измените текст во вкладке «Текст» или попросите агента в чате сократить текст диктора до " +
                fit.targetDuration +
                " с."}
          </p>
          {prompt && fit && (
            <div className="grid gap-1">
              <p className="text-subtle">
                Скопируйте запрос и отправьте его в чате этого варианта.
              </p>
              <p className="select-all rounded-md bg-canvas p-3">
                Сократи текст диктора до {fit.targetDuration} с. Сохрани ключевые мысли и точные
                паузы. Не запускай синтез.
              </p>
            </div>
          )}
          {!declined && fit && (
            <p className="text-subtle">
              Чтобы уложиться в {fit.targetDuration} с, нужна скорость{" "}
              <strong className="text-ink">
                {fit.requiredSpeed.toLocaleString("ru-RU", { maximumFractionDigits: 3 })}×
              </strong>
              . При ускорении выше {fit.limit.toLocaleString("ru-RU")}× качество речи может
              ухудшиться. Разрешение действует только для этой сборки.
            </p>
          )}
          {timingIssue && (
            <div className="grid gap-1 wrap-anywhere">
              {timingIssue.message !== job.message && <p>{timingIssue.message}</p>}
              <p>
                Монтаж не изменён.{" "}
                {timingIssue.canRecognize
                  ? "Синхронизацию можно повторить по сохранённой записи без нового синтеза."
                  : "Проверьте привязку фразы и закреплённые позиции или выберите другой дубль. Затем соберите дорожку заново."}
              </p>
            </div>
          )}
          {!declined && pauseIssue && pauseIssue.message !== job.message && (
            <p className="text-subtle">{pauseIssue.message}</p>
          )}
          {!declined && (timingIssue?.canRecognize || pauseIssue?.canRecognize) && (
            <p className="text-subtle">{notice}</p>
          )}
        </>
      )}
      {!active && job.hasAudio && (
        <audio
          aria-label="Сохранённая озвучка"
          controls
          preload="none"
          className="w-full"
          src={"/api/bestgen" + path + "/" + job.id + "/audio"}
        />
      )}
      {!active && job.deletionBlocked && <p className="text-subtle">{job.deletionBlocked}</p>}
      <div className="flex flex-wrap gap-2">
        {active ? (
          <ActionButton disabled={disabled || job.cancelling} onClick={() => run("cancel")}>
            Остановить озвучку
          </ActionButton>
        ) : deleting && !job.deletionBlocked ? (
          <>
            <ActionButton
              disabled={disabled}
              data-agent-confirm="Удаляет сохранённую сборку"
              onClick={() => {
                setDeleting(false);
                run("delete");
              }}
            >
              Подтвердить удаление сборки
            </ActionButton>
            <ActionButton onClick={() => setDeleting(false)}>Оставить</ActionButton>
          </>
        ) : (
          <>
            {job.status === "completed" || job.status === "stale" ? (
              job.kind === "clip" ? null : (
                <>
                  <ActionButton
                    disabled={disabled}
                    onClick={() => run("apply")}
                    data-agent-confirm="Заменяет дорожку прежней записью"
                  >
                    Применить запись
                  </ActionButton>
                  {job.status === "stale" && (
                    <ActionButton disabled={disabled} onClick={prepare}>
                      Озвучить изменения
                    </ActionButton>
                  )}
                </>
              )
            ) : job.status === "uncertain" ? (
              <ActionButton
                disabled={disabled}
                data-agent-confirm="Возможно повторное списание"
                onClick={() => run("resume", { allowUncertain: true })}
              >
                Повторить с риском списания
              </ActionButton>
            ) : decision ? (
              <>
                {fit && (
                  <>
                    <ActionButton disabled={disabled} onClick={changeDuration}>
                      Изменить хронометраж
                    </ActionButton>
                    <ActionButton disabled={disabled} onClick={editText}>
                      Редактировать текст
                    </ActionButton>
                    <ActionButton
                      disabled={disabled}
                      aria-expanded={prompt}
                      onClick={() => setPrompt(!prompt)}
                    >
                      Сократить с агентом
                    </ActionButton>
                  </>
                )}
                {timingIssue && !timingIssue.canRecognize ? (
                  <ActionButton disabled={disabled} onClick={showFragments}>
                    Выбрать другой дубль
                  </ActionButton>
                ) : declined ? (
                  <ActionButton onClick={() => setDeclined(false)}>Показать варианты</ActionButton>
                ) : (
                  <>
                    {fit && (
                      <ActionButton
                        disabled={disabled}
                        data-agent-confirm="Ускорение может ухудшить качество"
                        onClick={() => run("resume", { approvedSpeed: fit.requiredSpeed })}
                      >
                        Ускорить эту сборку
                      </ActionButton>
                    )}
                    {timingIssue?.canRecognize && (
                      <ActionButton
                        disabled={disabled}
                        data-agent-confirm={notice}
                        onClick={() => run("resume", { allowTimingRecognition: allowRecognition })}
                      >
                        {allowRecognition
                          ? "Распознать и синхронизировать"
                          : "Синхронизировать по меткам"}
                      </ActionButton>
                    )}
                    {pauseIssue?.canRecognize && (
                      <ActionButton
                        disabled={disabled}
                        data-agent-confirm={notice}
                        onClick={() => run("resume", { allowPauseRecognition: allowRecognition })}
                      >
                        {allowRecognition ? "Распознать для паузы" : "Добавить паузу по меткам"}
                      </ActionButton>
                    )}
                    <ActionButton disabled={disabled} onClick={() => setDeclined(true)}>
                      Оставить запись
                    </ActionButton>
                  </>
                )}
              </>
            ) : (
              <ActionButton
                disabled={disabled}
                data-agent-confirm="Продолжение может расходовать квоту"
                onClick={() => run("resume")}
              >
                Продолжить
              </ActionButton>
            )}
            {!job.deletionBlocked && (
              <ActionButton disabled={disabled} intent="quiet" onClick={() => setDeleting(true)}>
                Удалить сборку
              </ActionButton>
            )}
          </>
        )}
      </div>
    </section>
  );
}
