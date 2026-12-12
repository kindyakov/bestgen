export function previewFrameUrl(source: string, studioOrigin: string, video = false) {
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
  }
  if (video) url.searchParams.set("bestgen-preview-frame", "1");
  return url.href;
}

export function isYandexBrowser() {
  return typeof navigator !== "undefined" && /\bYaBrowser\//.test(navigator.userAgent);
}

export function browserVideoPreview(url: string | undefined) {
  return isYandexBrowser() ? url : undefined;
}

export async function waitForVideoPreview(url: string, signal: AbortSignal) {
  const deadline = AbortSignal.timeout(120_000);
  const request = AbortSignal.any([signal, deadline]);
  try {
    while (true) {
      request.throwIfAborted();
      const response = await fetch(`${url}?status=1`, { cache: "no-store", signal: request });
      if (response.status === 200) return;
      if (response.status !== 202) {
        const details = await response.json().catch(() => undefined);
        throw new Error(details?.message ?? "Кадры предпросмотра недоступны.");
      }
      await new Promise((resolve) => window.setTimeout(resolve, 750));
    }
  } catch (error) {
    if (deadline.aborted && !signal.aborted) {
      throw new Error("Сборка предпросмотра затянулась. Попробуйте обновить превью.", {
        cause: error,
      });
    }
    throw error;
  }
}

export function waitForPreviewFrame(frame: HTMLIFrameElement, signal: AbortSignal, time?: number) {
  const listeners = new AbortController();
  let probeTimer: number | undefined;
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const source = frame.contentWindow;
    if (!source) throw new Error("Плеер предпросмотра недоступен.");
    const requestId = crypto.randomUUID();
    window.addEventListener(
      "message",
      (event) => {
        if (
          event.source !== source ||
          event.data?.type !== "bestgen:preview-frame" ||
          event.data.requestId !== requestId
        )
          return;
        if (event.data.failed) reject(new Error("Не удалось воспроизвести обновлённое превью."));
        else resolve();
      },
      { signal: listeners.signal },
    );
    signal.addEventListener("abort", () => reject(signal.reason), { signal: listeners.signal });
    // The runtime can report ready before the frame's probe listener has loaded.
    const probe = () =>
      source.postMessage({ type: "bestgen:watch-preview-frame", requestId, time }, "*");
    probe();
    probeTimer = window.setInterval(probe, 250);
  }).finally(() => {
    listeners.abort();
    window.clearInterval(probeTimer);
  });
}

export function reportPreviewReady(
  projectId: string,
  revision: string,
  mode: "html" | "video",
  loadMs: number,
) {
  void fetch(`/api/bestgen/preview/${projectId}/${revision}/player-ready`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode, loadMs }),
    keepalive: true,
  }).catch(() => undefined);
}
