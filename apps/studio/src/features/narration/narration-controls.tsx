"use client";
import { RecordingReview } from "./recording/recording-review";
import { useNarrationAction } from "./use-narration-action";
import { FragmentList } from "./assembly/fragment-list";
import { Pronunciation } from "./settings/pronunciation";
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion";
import { Input } from "@ui-sdk/react/input";
import { AudioLines, ChevronDown, Mic, Upload } from "lucide-react";
import { useState } from "react";
import { type OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import { FileDropField } from "@/shared/ui/file-drop-field";
import { useRecording } from "./recording/use-recording";
import { AssemblyProgress } from "./assembly/assembly-progress";
import { useAssembly } from "./assembly/use-assembly";
import { useNarrationJobs } from "./assembly/use-narration-jobs";
import { VariantVoicePanel } from "./settings/variant-voice";
import { useVariantVoice } from "./settings/use-variant-voice";

export function NarrationControls({
  showFragments,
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
  showFragments: () => void;
  editText: () => void;
  visible: boolean;
  project: Pick<OpenProject, "projectId" | "revision" | "previewUrl"> &
    Partial<Pick<OpenProject, "name" | "variant">>;
  onUpdated: (project: Pick<OpenProject, "projectId">) => void;
}) {
  const [dirty, setDirty] = useState(false);
  const [dictionaryDirty, setDictionaryDirty] = useState(false);

  const [target, setTarget] = useState<string>();

  const path = "/projects/" + project.projectId + "/narration";
  const speaker = useVariantVoice(path, visible, project.revision);
  const jobs = useNarrationJobs(
    path + "/jobs",
    project.variant
      ? project.variant.projectName + " · " + project.variant.name
      : (project.name ?? "Озвучка"),
    visible,
    project.revision,
  );

  const action = useNarrationAction();
  const { pending, error, message, setError, setPending } = action;
  const { file, setFile, review, importFile, refreshRecording } = useRecording({
    action,
    path,
    project,
    visible,
    dirty,
    publishedJob: jobs.published,
    onUpdated,
  });
  const state = useAssembly({
    path,
    visible,
    revision: project.revision,
    dirty,
    dictionaryDirty,
    speaker,
    jobs,

    action,
    refreshRecording,
  });
  const {
    assembly,
    speed,
    setSpeed,
    duration,
    durationRef,
    setDuration,
    invalidSpeed,
    cannotStart,
    sections,
    setSections,
    prepare,
  } = state;
  const documentPanel = renderDocument?.(
    <FragmentList
      target={target}
      onTargetShown={() => setTarget(undefined)}
      path={path + "/fragments"}
      revision={project.revision}
      dirty={dirty}
      settingsDirty={speaker.dirty || dictionaryDirty}
      disabled={Boolean(cannotStart)}
      jobs={jobs}
      onPending={setPending}
      assembly={assembly}
      prepare={() => prepare()}
      onChange={state.fragmentsChanged}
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
                onClick={() => importFile(duration)}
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

            <AssemblyProgress
              state={state}
              path={path}
              jobs={jobs}
              speakerBusy={speaker.dirty || speaker.saving}
              pending={pending}
              showFragments={showFragments}
              editText={editText}
            />

            <RecordingReview
              review={review}
              project={project}
              jobs={jobs}
              cannotStart={Boolean(cannotStart)}
              rerecord={(fragment) => {
                if (!fragment) return prepare(true);
                setTarget(fragment);
                showFragments();
              }}
            />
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
