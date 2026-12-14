import type { SessionHandle } from "@workerdeck/client";

export type SteerOutcome = "delivered" | "unavailable" | "unknown";

export async function steerCodex(
  handle: SessionHandle,
  generation: number,
  id: string,
  text: string,
): Promise<SteerOutcome> {
  let stop = () => {};
  let disconnect = () => {};
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<SteerOutcome>((resolve) => {
      stop = handle.on("steerResult", (result) => {
        if (result.id === id) resolve(result.outcome);
      });
      disconnect = handle.on("connectionChange", (connected) => {
        if (!connected) resolve("unknown");
      });
      timeout = setTimeout(() => resolve("unknown"), 5000);
      if (!handle.steerOnly(generation, id, text)) resolve("unavailable");
    });
  } catch {
    return "unknown";
  } finally {
    clearTimeout(timeout);
    stop();
    disconnect();
  }
}
