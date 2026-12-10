"use client";

import { Progress, ProgressIndicator, ProgressLabel, ProgressTrack } from "@ui-sdk/react/progress";

const artwork = ["frame", "slate", "play", "lens", "audio", "timeline"];

export function StudioLoader({ visible }: { visible: boolean }) {
  return (
    <div
      data-studio-loading={visible ? "true" : "false"}
      aria-hidden={!visible}
      className="studio-loader"
    >
      <div className="studio-loader-content">
        <div className="studio-loader-artwork" aria-hidden="true">
          <span className="studio-loader-lettering">Bestgen</span>
          {artwork.map((name) => (
            <img
              key={name}
              src={`/studio-loader/${name}.webp`}
              alt=""
              className="studio-loader-asset"
              data-artwork={name}
            />
          ))}
        </div>
        <Progress value={null} className="studio-loader-progress">
          <ProgressTrack className="studio-loader-track">
            <ProgressIndicator className="studio-loader-indicator" />
          </ProgressTrack>
          <ProgressLabel className="studio-loader-label">Открываем студию…</ProgressLabel>
        </Progress>
      </div>
    </div>
  );
}
