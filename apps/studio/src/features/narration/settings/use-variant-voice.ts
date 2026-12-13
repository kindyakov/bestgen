import { useEffect, useState } from "react";
import { apiRequest } from "@/shared/api/request";
import type { paths } from "@/shared/api/schema.generated";

type Endpoint = paths["/projects/{id}/narration/settings"];
export type VariantVoice = Endpoint["get"]["responses"][200]["content"]["application/json"];
type Change = Endpoint["put"]["requestBody"]["content"]["application/json"];

export function useVariantVoice(path: string, visible: boolean, revision: string) {
  const [voice, setVoice] = useState<VariantVoice>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [dirty, setDirty] = useState(false);
  const url = path + "/settings";
  useEffect(() => {
    if (!visible) {
      setVoice(undefined);
      setDirty(false);
      return;
    }
    let active = true;
    setError("");
    void apiRequest<VariantVoice>(url).then(
      (result) => {
        if (active) setVoice(result);
      },
      (problem: Error) => {
        if (active) setError(problem.message);
      },
    );
    return () => {
      active = false;
    };
  }, [url, visible, revision, attempt]);

  async function save(change: Change) {
    setSaving(true);
    setError("");
    try {
      setVoice(await apiRequest<VariantVoice>(url, "PUT", change));
      setDirty(false);
      return true;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось сохранить голос.");
      return false;
    } finally {
      setSaving(false);
    }
  }
  return { voice, saving, dirty, setDirty, error, save, retry: () => setAttempt((n) => n + 1) };
}
