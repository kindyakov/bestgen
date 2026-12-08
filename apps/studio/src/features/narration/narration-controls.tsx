"use client";

import { AudioLines, Mic, Upload } from "lucide-react";
import { useId, useState } from "react";
import type { OpenProject } from "@/shared/api/projects";
import { ActionButton } from "@/shared/ui/action-button";

export function NarrationControls({
  project,
  onUpdated,
}: {
  project: OpenProject;
  onUpdated: (project: OpenProject) => void;
}) {
  const input = useId();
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
    <details className="rounded-2xl bg-panel px-5 py-4 shadow-sm">
      <summary className="cursor-pointer font-semibold">
        <AudioLines aria-hidden="true" className="mr-2 inline size-4" />
        Озвучка
      </summary>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="grid max-w-full gap-1 text-sm">
          <label htmlFor={input}>Запись WAV или MP3</label>
          <input
            id={input}
            type="file"
            accept=".wav,.mp3,audio/wav,audio/mpeg"
            disabled={pending}
            onChange={(event) => setFile(event.currentTarget.files?.[0])}
            className="w-full text-sm file:mr-2 file:rounded-md file:border file:border-edge file:bg-canvas file:px-3 file:py-2 file:text-ink"
          />
        </div>
        <label className="grid gap-1 text-sm">
          Хронометраж, с
          <input
            type="number"
            min="1"
            max="7200"
            step="0.01"
            value={duration}
            onChange={(event) => setDuration(event.currentTarget.value)}
            placeholder="По записи"
            className="w-32 rounded-md border border-edge bg-canvas p-2"
          />
        </label>
        <ActionButton disabled={!file || pending} onClick={() => run("import")}>
          <Upload aria-hidden="true" className="size-4" />
          Импортировать
        </ActionButton>
        <ActionButton disabled={pending} onClick={() => run("synthesize")}>
          <Mic aria-hidden="true" className="size-4" />
          Озвучить текст
        </ActionButton>
      </div>
      {pending && (
        <p className="mt-2 text-sm text-subtle" role="status">
          Подготавливаем озвучку…
        </p>
      )}
      {message && (
        <p className="mt-2 text-sm text-subtle" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="mt-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </details>
  );
}
