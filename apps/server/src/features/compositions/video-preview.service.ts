import { rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { errorKind, logger } from "@bestgen/logging";
import {
  compositionPublishedAt,
  readPreview,
  videoPreviewFile,
  videoPreviewSnapshot,
} from "./composition-revisions";

type VideoPreview =
  | { status: "preparing" }
  | { status: "ready"; file: ReturnType<typeof Bun.file>; readyAt: number }
  | { status: "failed"; message: string };

const log = logger("video-preview");
const jobs = new Map<string, VideoPreview>();
let queue: Promise<void> = Promise.resolve();

export function videoPreviewReadyAt(projectId: string, revision: string) {
  const preview = jobs.get(`${projectId}/${revision}`);
  return preview?.status === "ready" ? preview.readyAt : undefined;
}

export function prepareVideoPreview(projectId: string, revision: string): VideoPreview | undefined {
  const snapshot = videoPreviewSnapshot(projectId, revision);
  if (!snapshot) return undefined;
  const identity = `${projectId}/${revision}`;
  const current = jobs.get(identity);
  if (current) {
    if (current.status === "failed") jobs.delete(identity);
    return current;
  }
  const pending = { status: "preparing" } as const;
  jobs.set(identity, pending);
  const enqueuedAt = performance.now();
  const publishedAt = compositionPublishedAt(projectId, revision);
  const renderLog = log.child({ projectId, revision });
  renderLog.info(
    {
      ...(publishedAt !== undefined && { sincePublishedMs: Math.round(enqueuedAt - publishedAt) }),
    },
    "video_preview.queued",
  );
  queue = queue.then(async () => {
    const startedAt = performance.now();
    const queueMs = Math.round(startedAt - enqueuedAt);
    renderLog.info({ queueMs }, "video_preview.render_started");
    const destination = join(snapshot, videoPreviewFile);
    const temporary = `${destination}.tmp`;
    try {
      const { renderCanvasPreview } = await import("@bestgen/hyperframes/preview-video");
      const capture = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch(request) {
          if (request.method !== "GET") return new Response(null, { status: 405 });
          let file: string;
          try {
            file = decodeURIComponent(new URL(request.url).pathname.slice(1));
          } catch {
            return new Response(null, { status: 404 });
          }
          const content =
            file === "index.html"
              ? Bun.file(join(snapshot, file), { type: "text/html; charset=utf-8" })
              : readPreview(projectId, revision, file);
          if (!content) return new Response(null, { status: 404 });
          return new Response(content, {
            headers: {
              "Content-Type":
                typeof content === "string" ? "text/html; charset=utf-8" : content.type,
              "Content-Security-Policy": [
                "default-src 'none'",
                "script-src 'unsafe-inline' 'self'",
                "style-src 'unsafe-inline' 'self'",
                "img-src 'self' data: blob:",
                "font-src 'self' data:",
                "media-src 'self' data: blob:",
                "connect-src 'self'",
                "base-uri 'none'",
                "form-action 'none'",
              ].join("; "),
            },
          });
        },
      });
      const { softwareFallback } = await renderCanvasPreview(
        new URL("/index.html?bestgen-render=1", capture.url),
        temporary,
      ).finally(() => capture.stop(true));
      await rename(temporary, destination);
      const readyAt = performance.now();
      jobs.set(identity, {
        status: "ready",
        file: Bun.file(destination, { type: "video/webm" }),
        readyAt,
      });
      renderLog.info(
        { queueMs, renderMs: Math.round(readyAt - startedAt), softwareFallback },
        "video_preview.ready",
      );
    } catch (error) {
      renderLog.warn(
        {
          queueMs,
          renderMs: Math.round(performance.now() - startedAt),
          errorType: errorKind(error),
        },
        "video_preview.render_failed",
      );
      jobs.set(identity, {
        status: "failed",
        message:
          "Не удалось подготовить кадры для Яндекс Браузера. Обновите превью для повторной попытки.",
      });
    } finally {
      await rm(temporary, { force: true }).catch(() => undefined);
    }
  });
  return pending;
}
