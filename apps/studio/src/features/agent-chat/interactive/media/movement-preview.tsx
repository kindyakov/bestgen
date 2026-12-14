import type { AnimationValues } from "@bestgen/interactive-chat/animation";
import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";

const starts = {
  left: "translateX(42px)",
  right: "translateX(-42px)",
  up: "translateY(24px)",
  down: "translateY(-24px)",
};

export function MovementPreview({
  scene,
  duration,
  direction,
  smooth,
}: AnimationValues & { scene: string }) {
  const marker = useRef<HTMLSpanElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);
  useEffect(() => {
    if (!playing) return;
    const movement = marker.current?.animate(
      [
        { transform: starts[direction], easing: smooth ? "ease-in-out" : "linear" },
        { transform: "translate(0)" },
      ],
      { duration: duration * 1000, iterations: Infinity },
    );
    return () => movement?.cancel();
  }, [direction, duration, playing, smooth]);

  return (
    <figure className="min-w-0 overflow-hidden rounded-xl border border-edge bg-canvas">
      <div
        aria-label="Предпросмотр движения"
        className="grid h-28 place-items-center overflow-hidden bg-[radial-gradient(var(--bestgen-edge)_1px,transparent_1px)] bg-size-[14px_14px]"
      >
        <span
          ref={marker}
          className="size-7 rounded-lg border border-focus bg-focus shadow-lg shadow-focus/20"
        />
      </div>
      <figcaption className="flex items-center justify-between gap-2 border-t border-edge px-3 py-1.5 text-xs font-medium text-subtle">
        <span>Пример движения для сцены {scene}</span>
        <ActionButton
          className="size-8 min-h-8! shrink-0 px-0!"
          intent="quiet"
          aria-label={playing ? "Остановить предпросмотр" : "Запустить предпросмотр"}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? (
            <Pause aria-hidden="true" className="size-4" />
          ) : (
            <Play aria-hidden="true" className="size-4" />
          )}
        </ActionButton>
      </figcaption>
    </figure>
  );
}
