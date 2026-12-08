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
import { useState } from "react";
import type { OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";
import { FileDropField } from "@/shared/ui/file-drop-field";

export function NarrationControls({
  project,
  onUpdated,
}: {
  project: OpenProject;
  onUpdated: (project: OpenProject) => void;
}) {
  const [file, setFile] = useState<File>();
  const [duration, setDuration] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function run(operation: "import" | "synthesize") {
    setPending(true);
    setError("");
    setMessage("");
    const body = new FormData();
    if (file) body.set("file", file);
    const query = duration ? `?duration=${encodeURIComponent(duration)}` : "";
    try {
      const response = await fetch(
        `/api/bestgen/projects/${project.projectId}/narration/${operation}${query}`,
        { method: "POST", body: operation === "import" ? body : undefined },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "Не удалось подготовить озвучку.");
      onUpdated(result);
      setMessage("Озвучка подключена к композиции.");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Сбой озвучки.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      className="overflow-hidden rounded-xl border border-edge bg-panel"
      aria-label="Подготовка озвучки"
    >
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
              disabled={pending}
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
              <ActionButton disabled={!file || pending} onClick={() => run("import")}>
                <Upload aria-hidden="true" className="size-4" /> Импортировать
              </ActionButton>
              <ActionButton disabled={pending} onClick={() => run("synthesize")}>
                <Mic aria-hidden="true" className="size-4" /> Озвучить текст
              </ActionButton>
            </div>
          </AccordionPanel>
        </AccordionItem>
      </Accordion>
      {pending && (
        <p className="px-4 pb-3 text-sm text-subtle" role="status">
          Подготавливаем озвучку…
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
