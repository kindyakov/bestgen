import type { NarrationAction } from "../use-narration-action";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";
import type { useVariantVoice } from "../settings/use-variant-voice";
import type { useNarrationJobs, ResumeOptions } from "./use-narration-jobs";

type Plan =
  paths["/projects/{id}/narration/jobs/plan"]["post"]["responses"][200]["content"]["application/json"];

export function useAssembly({
  path,
  visible,
  revision,
  dirty,
  dictionaryDirty,
  speaker,
  jobs,
  action,
  refreshRecording,
}: {
  path: string;
  visible: boolean;
  revision: string;
  dirty: boolean;
  dictionaryDirty: boolean;
  speaker: ReturnType<typeof useVariantVoice>;
  jobs: ReturnType<typeof useNarrationJobs>;
  action: NarrationAction;
  refreshRecording: () => void;
}) {
  const [speed, setSpeed] = useState("1");
  const invalidSpeed = !(Number(speed) >= 0.75 && Number(speed) <= 1.5);
  const durationRef = useRef<HTMLInputElement>(null);
  const [duration, setDuration] = useState("");

  const [plan, setPlan] = useState<Plan>();
  const [sections, setSections] = useState(["audio"]);
  const planRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (plan) planRef.current?.scrollIntoView({ block: "nearest" });
  }, [plan]);
  const [force, setForce] = useState(false);

  const assembly = { speed: Number(speed), ...(duration && { duration: Number(duration) }) };
  const cannotStart =
    dirty ||
    invalidSpeed ||
    Boolean(action.pending) ||
    speaker.saving ||
    speaker.dirty ||
    dictionaryDirty ||
    jobs.active;

  useEffect(
    () => setPlan(undefined),
    [visible, revision, duration, speed, dirty, dictionaryDirty, speaker.voice],
  );
  async function prepare(newTake = false) {
    action.clear();
    if (cannotStart) return;
    setSections(["audio"]);

    setForce(newTake);
    setPlan(undefined);
    await action.run("Считаем фрагменты…", "Не удалось подготовить озвучку.", async () => {
      setPlan(
        await apiRequest<Plan>(path + "/jobs/plan", "POST", {
          force: newTake,
          ...assembly,
        }),
      );
    });
  }

  async function start() {
    if (!plan || cannotStart) return;

    setPlan(undefined);
    await action.run(
      "Запускаем озвучку…",
      "Не удалось запустить озвучку.",
      async () => {
        await jobs.submit(path + "/jobs", {
          force,
          fingerprint: plan.fingerprint,
          ...assembly,
        });
      },
      jobs.reload,
    );
    refreshRecording();
  }

  async function changeJob(
    id: string,
    operation: "cancel" | "resume" | "apply" | "delete",
    options: ResumeOptions = { allowUncertain: false },
  ) {
    action.clear();
    setPlan(undefined);
    await action.run("Обновляем сборку…", "Сбой озвучки.", async () => {
      if (operation === "delete") await jobs.remove(id);
      else
        await jobs.submit(
          path + "/jobs/" + id + "/" + operation,
          operation === "resume" ? options : {},
        );
    });
    refreshRecording();
  }

  function fragmentsChanged() {
    setPlan(undefined);
    setSections(["audio"]);
  }
  return {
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
    plan,
    planRef,
    force,
    prepare,
    start,
    changeJob,
    cancel: () => setPlan(undefined),
    fragmentsChanged,
  };
}
