import { useEffect } from "react";
import { create } from "zustand";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import { toast } from "@/shared/ui/toast";

type Jobs =
  paths["/projects/{id}/narration/jobs"]["get"]["responses"][200]["content"]["application/json"];
export type Job = Jobs["jobs"][number];
export const stages = {
  queued: "Ожидаем запуска",
  synthesizing: "Озвучиваем текст",
  assembling: "Собираем дорожку",
  publishing: "Подключаем к композиции",
  completed: "Озвучка готова",
  stale: "Запись для прежней версии",
  cancelled: "Озвучка остановлена",
  failed: "Озвучка прервана",
  uncertain: "Неизвестно, оплачен ли запрос",
};
export function running(job: Job) {
  return ["queued", "synthesizing", "assembling", "publishing"].includes(job.status);
}

type Entry = { jobs: Job[]; error?: string; published?: string };
const useRecordings = create<Record<string, Entry>>(() => ({}));

// Keep watching paid work even after the project panel unmounts.
async function observe(path: string, name: string) {
  const before = useRecordings.getState()[path];
  try {
    const result = await apiRequest<Jobs>(path);
    if (useRecordings.getState()[path] !== before) return;
    const finished = result.jobs.find(
      (job) => !running(job) && before?.jobs.some((old) => old.id === job.id && running(old)),
    );
    update(path, name, result.jobs, finished);
  } catch (error) {
    if (useRecordings.getState()[path] !== before) return;
    const entry = {
      jobs: [],
      ...before,
      error: error instanceof Error ? error.message : "Нет связи со студией.",
    };
    useRecordings.setState({ [path]: entry });
    if (entry.jobs.some(running)) schedule(path, name, entry, 5000);
  }
}
function schedule(path: string, name: string, entry: Entry, ms: number) {
  window.setTimeout(() => {
    if (useRecordings.getState()[path] === entry) void observe(path, name);
  }, ms);
}
function update(path: string, name: string, jobs: Job[], finished?: Job) {
  const entry: Entry = { jobs };
  if (finished) {
    if (finished.status === "completed" && finished.kind !== "clip") entry.published = finished.id;
    const notify = finished.status === "completed" ? toast.success : toast.warning;
    notify(
      finished.kind === "clip"
        ? finished.status === "completed"
          ? finished.fragment
            ? "Дубль готов"
            : "Реплика из чата готова"
          : (finished.fragment ? "Дубль · " : "Реплика из чата · ") + stages[finished.status]
        : stages[finished.status],
      {
        description: name + " · " + finished.duration.toFixed(1) + " с",
      },
    );
  }
  useRecordings.setState({ [path]: entry });
  if (jobs.some(running)) schedule(path, name, entry, 1500);
}
export function useNarrationJobs(path: string, name: string, visible: boolean, revision: string) {
  const entry = useRecordings((state) => state[path]);
  useEffect(() => {
    if (visible) void observe(path, name);
  }, [visible, path, name, revision]);

  async function submit(action: string, body: object) {
    const job = await apiRequest<Job>(action, "POST", body);
    const others =
      useRecordings.getState()[path]?.jobs.filter((item) => item.id !== job.id && !running(item)) ??
      [];
    update(path, name, [job, ...others], running(job) ? undefined : job);
  }
  async function remove(id: string) {
    try {
      await apiRequest(path + "/" + id, "DELETE");
    } finally {
      await observe(path, name);
    }
  }
  return {
    ...entry,
    active: entry?.jobs.some(running),
    submit,
    remove,
    reload: () => observe(path, name),
  };
}

export type ResumeOptions =
  paths["/projects/{id}/narration/jobs/{job}/{action}"]["post"]["requestBody"]["content"]["application/json"];
