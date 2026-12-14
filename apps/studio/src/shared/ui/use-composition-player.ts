import type { HyperframesPlayer } from "@bestgen/hyperframes/player";
import { useEffect, useRef, useState } from "react";

export function useCompositionPlayer(
  source: string,
  {
    hover = false,
    interactive = false,
    start,
    end,
    range,
  }: {
    hover?: boolean;
    interactive?: boolean;
    start?: number;
    end?: number;
    range?: { start: number; end: number };
  } = {},
) {
  const host = useRef<HTMLSpanElement>(null);
  const player = useRef<HyperframesPlayer | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [playing, setPlaying] = useState(false);
  const rangeStart = range?.start;
  const rangeEnd = range?.end;

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    const request = new AbortController();
    const { signal } = request;
    const timer = window.setTimeout(() => setStatus("error"), 15_000);
    async function prepare() {
      const { HyperframesPlayer } = await import("@bestgen/hyperframes/player");
      if (signal.aborted) return;
      const element = new HyperframesPlayer();
      player.current = element;
      element.className = "absolute inset-0 block size-full";
      element.setAttribute("sandbox-origin", "opaque");
      element.setAttribute("src-carries-runtime", "");
      element.setAttribute("disable-click-to-play", "");
      element.inert = !interactive;
      element.toggleAttribute("interactive", interactive);
      if (end === undefined) element.setAttribute("loop", "");
      if (rangeStart !== undefined && rangeEnd !== undefined) {
        element.setAttribute("range-start", String(rangeStart));
        element.setAttribute("range-end", String(rangeEnd));
      }
      if (hover || start !== undefined || rangeStart !== undefined)
        element.setAttribute("muted", "");
      const autoPlay = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (autoPlay && start === undefined && rangeStart === undefined) {
        element.setAttribute("autoplay", "");
      }
      if (start !== undefined && end !== undefined) {
        element.addEventListener(
          "timeupdate",
          () => {
            if (element.currentTime >= end) element.seek(start);
          },
          { signal },
        );
        element.addEventListener(
          "ended",
          () => {
            element.seek(start);
            element.play();
          },
          { signal },
        );
      }
      element.addEventListener(
        "ready",
        () => {
          window.clearTimeout(timer);
          if (start !== undefined) {
            element.seek(start);
            if (autoPlay) element.play();
          }
          setStatus("ready");
        },
        { signal, once: true },
      );
      element.addEventListener(
        "error",
        () => {
          window.clearTimeout(timer);
          setStatus("error");
        },
        { signal },
      );
      element.addEventListener("play", () => setPlaying(true), { signal });
      element.addEventListener("pause", () => setPlaying(false), { signal });
      container?.append(element);
      element.setAttribute("src", source);
    }
    const loadTimer = window.setTimeout(
      () => {
        void prepare().catch(() => {
          window.clearTimeout(timer);
          if (!signal.aborted) setStatus("error");
        });
      },
      hover ? 140 : 0,
    );
    return () => {
      window.clearTimeout(loadTimer);
      window.clearTimeout(timer);
      request.abort();
      player.current?.remove();
      player.current = null;
    };
  }, [source, hover, interactive, start, end, rangeStart, rangeEnd]);

  return { host, player, status, playing };
}
