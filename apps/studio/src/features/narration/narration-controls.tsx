"use client";

import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion";
import { Input } from "@ui-sdk/react/input";
import { AudioLines, ChevronDown, Mic, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { projectFileUrl, type OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import { FileDropField } from "@/shared/ui/file-drop-field";

import { VariantVoicePanel, useVariantVoice } from "./variant-voice";
type Transcript =
  paths["/projects/{id}/narration/transcribe"]["post"]["responses"][200]["content"]["application/json"];
type Recording =
  paths["/projects/{id}/narration/pending"]["get"]["responses"][200]["content"]["application/json"];

export function NarrationControls({
  visible,
  project,
  onUpdated,
}: {
  visible: boolean;
  project: Pick<OpenProject, "projectId" | "revision" | "previewUrl">;
  onUpdated: (project: OpenProject) => void;
}) {
  const [file, setFile] = useState<File>();
  const [duration, setDuration] = useState("");
  const [pending, setPending] = useState("");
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
  const unfinished = recording?.pending;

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

  async function run(operation: "import" | "synthesize" | "retry-timing") {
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

  return (
    <section
      className="overflow-hidden rounded-xl border border-edge bg-panel"
      aria-label="Подготовка озвучки"
    >
      <VariantVoicePanel state={speaker} disabled={Boolean(pending)} />
      <Accordion className="block w-full max-w-none" defaultValue={["audio"]}>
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
                  min="1"
                  max="7200"
                  step="0.01"
                  value={duration}
                  onValueChange={setDuration}
                  placeholder="По записи"
                  className="min-h-9 w-28 rounded-md border border-edge bg-canvas px-2.5 text-sm text-ink"
                />
              </label>
              <ActionButton disabled={!file || Boolean(pending)} onClick={() => run("import")}>
                <Upload aria-hidden="true" className="size-4" /> Импортировать
              </ActionButton>
              <ActionButton
                disabled={Boolean(pending) || speaker.saving || speaker.dirty}
                onClick={() => run("synthesize")}
              >
                <Mic aria-hidden="true" className="size-4" />{" "}
                {speaker.voice?.recording ? "Переозвучить текст" : "Озвучить текст"}
              </ActionButton>
            </div>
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
                  disabled={Boolean(pending)}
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
}
