import type { HyperframesPlayer } from "@bestgen/hyperframes/player";

export function seekPreview(player: HyperframesPlayer | null | undefined, seconds: number) {
  player?.seek(seconds, { keepPlaying: true });
}

export function previewFrameUrl(source: string, studioOrigin: string) {
  const url = new URL(source, studioOrigin);
  if (
    url.origin === studioOrigin &&
    url.protocol === "http:" &&
    url.pathname.startsWith("/api/bestgen/preview/")
  ) {
    // Give each variant a separate loopback site so a busy outgoing frame
    // cannot queue the next navigation behind its canvas work in Chromium.
    const id = /^\/api\/bestgen\/preview\/([a-f0-9]{64})\//.exec(url.pathname)?.[1];
    if (id && (url.hostname === "127.0.0.1" || url.hostname === "localhost"))
      url.hostname = `preview-${id.slice(0, 32)}.localhost`;
    else if (url.hostname === "127.0.0.1") url.hostname = "localhost";
    else if (url.hostname === "localhost") url.hostname = "127.0.0.1";
    url.searchParams.set("bestgen-runtime", "0.10.42");
  }
  return url.href;
}

export function waitForSeek(frame: HTMLIFrameElement, time: number, signal: AbortSignal) {
  const channel = new MessageChannel();
  const listeners = new AbortController();
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    signal.addEventListener("abort", () => reject(signal.reason), { signal: listeners.signal });
    channel.port1.onmessage = ({ data }) => {
      if (data === "ready") resolve();
      else reject(new Error("Не удалось отрисовать кадр после перемотки. Обновите превью."));
    };
    frame.contentWindow?.postMessage({ type: "bestgen:seek-ready", time }, "*", [channel.port2]);
  }).finally(() => {
    listeners.abort();
    channel.port1.close();
    channel.port2.close();
  });
}
