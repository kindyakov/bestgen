import type { NarrationAction } from "../use-narration-action";
import { useEffect, useState, useEffectEvent } from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import type { OpenProject } from "@/shared/api/projects";

export type Transcript =
  paths["/projects/{id}/narration/transcribe"]["post"]["responses"][200]["content"]["application/json"];
export type Recording =
  paths["/projects/{id}/narration/pending"]["get"]["responses"][200]["content"]["application/json"];

export function useRecording({
  action,
  path,
  project,
  visible,
  dirty,
  publishedJob,
  onUpdated,
}: {
  action: NarrationAction;
  path: string;
  project: Pick<OpenProject, "projectId" | "revision">;
  visible: boolean;
  dirty: boolean;
  publishedJob?: string;
  onUpdated: (project: Pick<OpenProject, "projectId">) => void;
}) {
  const [file, setFile] = useState<File>();

  const { pending, setMessage } = action;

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

  const published = useEffectEvent(() => {
    onUpdated(project);
    refreshRecording();
    setRecognized(undefined);
  });
  useEffect(() => {
    if (publishedJob) published();
  }, [publishedJob]);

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

  useEffect(() => {
    if (dirty && recognized) setRecognized(undefined);
  }, [dirty, recognized]);

  async function transcribe(allowRecognition: boolean) {
    action.clear();
    await action.run("Проверяем запись…", "Не удалось распознать речь.", async () => {
      setRecognized({
        revision: project.revision,
        source: recording?.source,
        transcript: await apiRequest<Transcript>(path + "/transcribe", "POST", {
          mode: "words",
          ...(allowRecognition && { allowRecognition }),
        }),
      });
      refreshRecording();
    });
  }

  async function run(operation: "import" | "retry-timing", duration?: string) {
    const label =
      operation === "retry-timing"
        ? "Синхронизируем сохранённую запись…"
        : "Подготавливаем озвучку…";
    action.clear();
    const body = new FormData();
    if (file) body.set("file", file);
    const query =
      duration && operation !== "retry-timing" ? `?duration=${encodeURIComponent(duration)}` : "";
    await action.run(label, "Сбой озвучки.", async () => {
      const result = await apiRequest<OpenProject>(
        path + "/" + operation + query,
        "POST",
        operation === "import" ? body : undefined,
      );
      setRecording(undefined);
      setRecognized(undefined);
      onUpdated(result);
      setMessage("Озвучка подключена к композиции.");
    });
    refreshRecording();
  }

  function refreshRecording() {
    setRefresh((value) => value + 1);
  }
  return {
    file,
    setFile,
    importFile: (duration: string) => run("import", duration),
    refreshRecording,
    review: {
      recording,
      transcript,
      loadError,
      refreshRecording,
      transcribe,
      retryTiming: () => run("retry-timing"),
      pending,
    },
  };
}
