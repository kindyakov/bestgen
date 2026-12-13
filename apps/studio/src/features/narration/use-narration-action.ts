import { useState } from "react";

export function useNarrationAction() {
  const [pending, setPending] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  function clear() {
    setError("");
    setMessage("");
  }
  async function run(
    label: string,
    fallback: string,
    action: () => Promise<void>,
    onError?: () => void,
  ) {
    setPending(label);
    try {
      await action();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : fallback);
      onError?.();
    } finally {
      setPending("");
    }
  }
  return { pending, message, error, clear, run, setPending, setError, setMessage };
}
export type NarrationAction = ReturnType<typeof useNarrationAction>;
