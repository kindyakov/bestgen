"use client";
import { FragmentList } from "./fragment-list";
import { Pronunciation } from "./pronunciation";

import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion";
import { Input } from "@ui-sdk/react/input";
import { AudioLines, ChevronDown, Mic, Upload } from "lucide-react";
import { useEffect, useRef, useState, useEffectEvent } from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { projectFileUrl, type OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import { FileDropField } from "@/shared/ui/file-drop-field";

import { JobPanel, type ResumeOptions, running, useNarrationJobs } from "./narration-jobs";
import { VariantVoicePanel, useVariantVoice } from "./variant-voice";
type Plan =
  paths["/projects/{id}/narration/jobs/plan"]["post"]["responses"][200]["content"]["application/json"];
type Transcript =
  paths["/projects/{id}/narration/transcribe"]["post"]["responses"][200]["content"]["application/json"];
type Recording =
  paths["/projects/{id}/narration/pending"]["get"]["responses"][200]["content"]["application/json"];

export function NarrationControls({
  renderDocument,
  editText,
  visible,
  project,
  onUpdated,
}: {
  renderDocument?: (
    fragments: React.ReactNode,
    onDirty: (dirty: boolean) => void,
  ) => React.ReactNode;
  editText: () => void;
  visible: boolean;
  project: Pick<OpenProject, "projectId" | "revision" | "previewUrl"> &
    Partial<Pick<OpenProject, "name" | "variant">>;
  onUpdated: (project: Pick<OpenProject, "projectId">) => void;
}) {
  const [dirty, setDirty] = useState(false);
  const [dictionaryDirty, setDictionaryDirty] = useState(false);
  const [file, setFile] = useState<File>();
  const [speed, setSpeed] = useState("1");
  const invalidSpeed = !(Number(speed) >= 0.75 && Number(speed) <= 1.5);
  const durationRef = useRef<HTMLInputElement>(null);
  const [duration, setDuration] = useState("");
  const [pending, setPending] = useState("");
  const [plan, setPlan] = useState<Plan>();
  const [sections, setSections] = useState(["audio"]);
  const planRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (plan) planRef.current?.scrollIntoView({ block: "nearest" });
  }, [plan]);
  const [force, setForce] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [recording, setRecording] = useState<Recording>();
  const [recognized, setRecognized] = useState<{
    transcript: Transcript;
    revision: string;
    source?: string;
  }>();
  const transcript =
    recognized?.revision === project.revision && recognized.source === recording?.source
      ? recognized.transcript
      : undefined;

  const [refresh, setRefresh] = useState(0);
  const [loadError, setLoadError] = useState("");
  const path = "/projects/" + project.projectId + "/narration";
  const speaker = useVariantVoice(path, visible, project.revision);
  const jobs = useNarrationJobs(
    path + "/jobs",
    project.variant
      ? project.variant.projectName + " · " + project.variant.name
      : (project.name ?? "Озвучка"),
    visible,
  );
  const published = useEffectEvent(() => {
    onUpdated(project);
    setRefresh((n) => n + 1);
    setRecognized(undefined);
  });
  useEffect(() => {
    if (jobs.published) published();
  }, [jobs.published]);
  const unfinished = recording?.pending;
  const assembly = { speed: Number(speed), ...(duration && { duration: Number(duration) }) };
  const cannotStart =
    dirty ||
    invalidSpeed ||
    Boolean(pending) ||
    speaker.saving ||
    speaker.dirty ||
    dictionaryDirty ||
    jobs.active;

  useEffect(() => {
    if (!visible) {
      setRecording(undefined);
      return;
    }
    let active = true;
    setLoadError("");
    void apiRequest<Recording>(path + "/pending").then(
      (result) => {
        if (active) setRecording(result);
      },
      (problem: Error) => {
        if (active) {
          setRecording(undefined);
          setLoadError(problem.message);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [visible, project.revision, path, refresh]);

  async function transcribe(mode: "text" | "words") {
    setError("");
    setMessage("");
    setPending("Распознаём речь…");
    try {
      setRecognized({
        revision: project.revision,
        source: recording?.source,
        transcript: await apiRequest<Transcript>(path + "/transcribe", "POST", { mode }),
      });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось распознать речь.");
    } finally {
      setPending("");
    }
  }

  useEffect(
    () => setPlan(undefined),
    [visible, project.revision, duration, speed, dirty, dictionaryDirty, speaker.voice],
  );
  async function prepare(newTake = false) {
    setError("");
    setMessage("");
    if (cannotStart) return;
    setSections(["audio"]);
    setPending("Считаем фрагменты…");
    setForce(newTake);
    setPlan(undefined);
    try {
      setPlan(
        await apiRequest<Plan>(path + "/jobs/plan", "POST", {
          force: newTake,
          ...assembly,
        }),
      );
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось подготовить озвучку.");
    } finally {
      setPending("");
    }
  }

  async function start() {
    if (!plan || cannotStart) return;
    setPending("Запускаем озвучку…");
    setPlan(undefined);
    try {
      await jobs.submit(path + "/jobs", {
        force,
        fingerprint: plan.fingerprint,
        ...assembly,
      });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось запустить озвучку.");
      void jobs.reload();
    } finally {
      setPending("");
      setRefresh((count) => count + 1);
    }
  }

  async function changeJob(
    id: string,
    action: "cancel" | "resume" | "apply" | "delete",
    options: ResumeOptions = { allowUncertain: false },
  ) {
    setError("");
    setMessage("");
    setPlan(undefined);
    setPending("Обновляем сборку…");
    try {
      if (action === "delete") await jobs.remove(id);
      else
        await jobs.submit(path + "/jobs/" + id + "/" + action, action === "resume" ? options : {});
    } catch (error) {
      setError(error instanceof Error ? error.message : "Сбой озвучки.");
    } finally {
      setPending("");
      setRefresh((count) => count + 1);
    }
  }

  async function run(operation: "import" | "retry-timing") {
    setPending(
      operation === "retry-timing"
        ? "Синхронизируем сохранённую запись…"
        : "Подготавливаем озвучку…",
    );
    setError("");
    setMessage("");
    const body = new FormData();
    if (file) body.set("file", file);
    const query =
      duration && operation !== "retry-timing" ? `?duration=${encodeURIComponent(duration)}` : "";
    try {
      const result = await apiRequest<OpenProject>(
        path + "/" + operation + query,
        "POST",
        operation === "import" ? body : undefined,
      );
      setRecording(undefined);
      setRecognized(undefined);
      onUpdated(result);
      setMessage("Озвучка подключена к композиции.");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Сбой озвучки.");
    } finally {
      setRefresh((count) => count + 1);
      setPending("");
    }
  }

  const documentPanel = renderDocument?.(
    <FragmentList
      path={path + "/fragments"}
      revision={project.revision}
      dirty={dirty}
      settingsDirty={speaker.dirty || dictionaryDirty}
      disabled={Boolean(cannotStart)}
      jobs={jobs}
      onPending={setPending}
      assembly={assembly}
      prepare={() => prepare()}
      onChange={() => setPlan(undefined)}
    />,
    setDirty,
  );
  const controls = (
    <section
      className="overflow-hidden rounded-xl border border-edge bg-panel"
      aria-label="Подготовка озвучки"
    >
      <VariantVoicePanel state={speaker} disabled={Boolean(pending)} />
      <Pronunciation path={path} disabled={Boolean(pending)} onDirty={setDictionaryDirty} />
      <Accordion className="block w-full max-w-none" value={sections} onValueChange={setSections}>
        <AccordionItem value="audio">
          <AccordionHeader>
            <AccordionTrigger className="group flex min-h-11 w-full cursor-pointer items-center gap-2 px-4 text-left text-sm font-semibold transition-none hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus">
              <AudioLines aria-hidden="true" className="size-4 text-subtle" /> Подготовка озвучки
              <ChevronDown
                aria-hidden="true"
                className="ml-auto size-4 text-subtle group-aria-expanded:rotate-180"
              />
            </AccordionTrigger>
          </AccordionHeader>
          <AccordionPanel className="grid gap-4 sm:grid-cols-2 border-t border-edge p-4">
            <FileDropField
              label="Запись WAV или MP3"
              file={file}
              accept=".wav,.mp3,audio/wav,audio/mpeg"
              disabled={Boolean(pending)}
              onChange={(value) => {
                setFile(value);
                setError("");
              }}
              onReject={() => setError("Выберите запись в формате WAV или MP3.")}
            />
            <div className="flex flex-wrap content-center items-end gap-3">
              <label className="grid gap-1 text-xs text-subtle">
                Хронометраж, с
                <Input
                  type="number"
                  ref={durationRef}
                  min="1"
                  max="7200"
                  step="0.01"
                  disabled={Boolean(pending)}
                  value={duration}
                  onValueChange={setDuration}
                  placeholder="По записи"
                  className="min-h-9 w-28 rounded-md border border-edge bg-canvas px-2.5 text-sm text-ink"
                />
              </label>
              <ActionButton
                disabled={!file || Boolean(pending) || jobs.active}
                onClick={() => run("import")}
              >
                <Upload aria-hidden="true" className="size-4" /> Импортировать
              </ActionButton>
            </div>
            <div className="sm:col-span-2 flex flex-wrap items-end gap-3">
              <label className="grid gap-1 text-xs text-subtle">
                Скорость речи, ×
                <Input
                  type="number"
                  min="0.75"
                  max="1.5"
                  step="0.01"
                  disabled={Boolean(pending)}
                  value={speed}
                  onValueChange={setSpeed}
                  aria-invalid={invalidSpeed}
                  className="min-h-9 w-28 rounded-md border border-edge bg-canvas px-2.5 text-sm text-ink"
                />
              </label>
              <ActionButton disabled={cannotStart} onClick={() => prepare()}>
                <Mic aria-hidden="true" className="size-4" />{" "}
                {speaker.voice?.recording ? "Переозвучить текст" : "Озвучить текст"}
              </ActionButton>
              {speaker.voice?.recording && (
                <ActionButton disabled={cannotStart} onClick={() => prepare(true)}>
                  Сгенерировать заново
                </ActionButton>
              )}
            </div>
            {invalidSpeed && (
              <p role="alert" className="sm:col-span-2 text-sm text-danger">
                Введите скорость от 0,75 до 1,5×.
              </p>
            )}
            <p className="sm:col-span-2 text-sm text-subtle">
              Скорость и паузы в тексте диктора меняются без повторного синтеза. Для паузы в 1,5 с
              вставьте <code>[pause:1.5]</code> и сохраните текст. Автоподгонка ускоряет речь до
              1,15×.
            </p>
            {jobs.error && (
              <div className="sm:col-span-2">
                <p role="alert" className="text-danger">
                  {jobs.error}
                </p>
                <ActionButton onClick={jobs.reload}>Обновить список сборок</ActionButton>
              </div>
            )}
            {plan && (
              <div
                ref={planRef}
                className="grid gap-2 sm:col-span-2 border-t border-edge pt-3 text-sm"
              >
                <p className="font-semibold">
                  {force ? "Новый дубль" : "Озвучка"} по сохранённому тексту · {plan.characters}{" "}
                  знаков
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
                  <ActionButton onClick={() => setPlan(undefined)}>Отмена</ActionButton>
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
                    (job.status === "stale" && Boolean(speaker.dirty || speaker.saving)) ||
                    Boolean(pending) ||
                    Boolean(jobs.active && !running(job))
                  }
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
            {loadError && (
              <div className="sm:col-span-2 text-sm text-danger">
                <p role="alert">{loadError}</p>
                <ActionButton onClick={() => setRefresh((count) => count + 1)}>
                  Обновить сведения о записи
                </ActionButton>
              </div>
            )}
            {unfinished && (
              <div className="grid gap-2 sm:col-span-2 border-t border-edge pt-3 text-sm">
                <p className="font-semibold">
                  WAV сохранён отдельно · {unfinished.duration.toFixed(2)} с
                </p>
                <p className="text-subtle">
                  {unfinished.message} Синхронизацию можно повторить без нового синтеза.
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
                  onClick={() => run("retry-timing")}
                >
                  Повторить синхронизацию
                </ActionButton>
              </div>
            )}
            {recording?.canTranscribe && (
              <div className="grid gap-2 sm:col-span-2 border-t border-edge pt-3 text-sm">
                <p className="font-semibold">Распознавание речи</p>
                <p className="text-subtle wrap-anywhere">
                  По вашему запросу Studio отправит запись {recording.source} в Google Gemini.
                  Распознавание расходует квоту API.
                </p>
                <div className="flex flex-wrap gap-2">
                  <ActionButton disabled={Boolean(pending)} onClick={() => transcribe("text")}>
                    Проверить текст
                  </ActionButton>
                  <ActionButton disabled={Boolean(pending)} onClick={() => transcribe("words")}>
                    Получить границы слов
                  </ActionButton>
                </div>
                {transcript && (
                  <div
                    role="status"
                    className="max-h-60 overflow-auto whitespace-pre-wrap wrap-anywhere rounded-md bg-canvas p-3"
                  >
                    <p>{transcript.text}</p>
                    {transcript.words && (
                      <p className="mt-2 tabular-nums">
                        {transcript.words
                          .map(
                            ({ start, end, word }) =>
                              start.toFixed(2) + " – " + end.toFixed(2) + " с  " + word,
                          )
                          .join("\n")}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </AccordionPanel>
        </AccordionItem>
      </Accordion>
      {pending && (
        <p className="px-4 pb-3 text-sm text-subtle" role="status">
          {pending}
        </p>
      )}
      {message && (
        <p className="px-4 pb-3 text-sm text-success" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="px-4 pb-3 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </section>
  );
  return (
    <>
      {documentPanel}
      <div className="border-t border-edge p-4">{controls}</div>
    </>
  );
}
