"use client";

import { Progress, ProgressIndicator, ProgressLabel, ProgressTrack } from "@ui-sdk/react/progress";

export function StudioLoader({ visible }: { visible: boolean }) {
  return (
    <div
      data-studio-loading={visible ? "true" : "false"}
      aria-hidden={!visible}
      className="studio-loader fixed inset-0 z-[70] grid place-items-center overflow-hidden bg-canvas px-6 text-ink"
    >
      <div className="relative grid w-full max-w-sm justify-items-center text-center">
        <img src="/studio-loading.png" alt="" className="w-full max-w-72" />
        <img src="/bestgen-wordmark.png" alt="Bestgen" className="mt-2 h-10 w-auto rounded-md" />
        <Progress value={null} className="relative mt-7 grid w-36 justify-items-center gap-3">
          <ProgressTrack className="h-1 w-full overflow-hidden rounded-full bg-edge">
            <ProgressIndicator className="studio-loader-indicator h-full rounded-full bg-action" />
          </ProgressTrack>
          <ProgressLabel className="whitespace-nowrap text-xs text-subtle">
            Открываем студию…
          </ProgressLabel>
        </Progress>
      </div>
    </div>
  );
}
