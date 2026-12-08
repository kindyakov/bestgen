"use client";

import type { HyperframesPlayer } from "@bestgen/hyperframes/player";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { PlaybackControls } from "./playback-controls";

const defaultRatio = 16 / 9;
const initialPlayback = { ready: false, time: 0, duration: 0, paused: true, ratio: defaultRatio };

export function PreviewPane({
  source,
  onPlayer,
}: {
  source: string;
  onPlayer?: (player: HyperframesPlayer | null) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<HyperframesPlayer | null>(null);
  const [playback, setPlayback] = useState(initialPlayback);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    const host = container.current;
    if (!host) return;
    let active = true;
    const reportError = () =>
      setProblem("Композиция не загрузилась в плеере. Проверьте проект и обновите превью.");
    const timeout = window.setTimeout(reportError, 15000);

    void import("@bestgen/hyperframes/player")
      .then(({ HyperframesPlayer }) => {
        if (!active) return;
        const element = new HyperframesPlayer();
        element.className = "absolute inset-0 block size-full";
        element.setAttribute("sandbox-origin", "opaque");
        element.setAttribute("src-carries-runtime", "");
        element.setAttribute("disable-click-to-play", "");
        const update = () => {
          if (element.ready && Number.isFinite(element.duration) && element.duration > 0) {
            clearTimeout(timeout);
            setProblem("");
            const ratio = element.compositionWidth / element.compositionHeight;
            setPlayback({
              ready: true,
              time: Math.min(element.duration, Math.max(0, element.currentTime)),
              duration: element.duration,
              paused: element.paused,
              ratio: Number.isFinite(ratio) && ratio > 0 ? ratio : defaultRatio,
            });
          }
        };

        for (const event of ["ready", "durationchange", "timeupdate", "play", "pause", "ended"]) {
          element.addEventListener(event, update);
        }
        element.addEventListener("error", reportError);
        player.current = element;
        onPlayer?.(element);
        host.replaceChildren(element);
        element.setAttribute("src", source);
      })
      .catch(() => {
        if (active) reportError();
      });

    return () => {
      active = false;
      clearTimeout(timeout);
      player.current?.remove();
      player.current = null;
      onPlayer?.(null);
    };
  }, [source, onPlayer]);

  return (
    <section
      aria-label="Предпросмотр композиции"
      className="overflow-hidden rounded-2xl bg-panel shadow-sm"
    >
      <div className="grid place-items-center bg-[#0b1026]">
        <div
          className="relative w-full max-w-[calc(49svh*var(--preview-ratio))] [aspect-ratio:var(--preview-ratio)]"
          style={{ "--preview-ratio": playback.ratio } as CSSProperties}
          ref={container}
        />
      </div>
      {problem ? (
        <p role="alert" className="px-5 py-4 text-danger">
          {problem}
        </p>
      ) : playback.ready ? (
        <PlaybackControls
          {...playback}
          onToggle={() => {
            const element = player.current;
            if (element?.paused) element.play();
            else element?.pause();
          }}
          onSeek={(seconds) => {
            player.current?.seek(seconds);
            setPlayback((state) => ({ ...state, time: seconds }));
          }}
        />
      ) : (
        <p role="status" className="px-5 py-4 text-subtle">
          Загружаем предпросмотр…
        </p>
      )}
    </section>
  );
}
