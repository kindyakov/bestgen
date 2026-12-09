import { rm } from "node:fs/promises";
import { errorKind, logger } from "@bestgen/logging";
import {
  EncodedPacket,
  EncodedVideoPacketSource,
  FilePathTarget,
  Output,
  WebMOutputFormat,
} from "mediabunny";
import puppeteer from "puppeteer-core";
import { resolveRenderBrowser } from "./render";

type Frame = {
  data: string;
  type: EncodedVideoChunkType;
  timestamp: number;
  duration: number;
};

const frameRate = 20;
const maxPreviewDimension = 640;
const log = logger("preview-video");

class PreviewCaptureError extends Error {}

async function capture<T>(operation: Promise<T>): Promise<T> {
  try {
    return await operation;
  } catch (error) {
    throw new PreviewCaptureError(error instanceof Error ? error.message : String(error), {
      cause: error,
    });
  }
}

export async function renderCanvasPreview(url: URL, destination: string) {
  const executablePath = await resolveRenderBrowser();
  try {
    await renderPreview(url, destination, executablePath, "--enable-gpu");
    return { softwareFallback: false };
  } catch (error) {
    if (!(error instanceof PreviewCaptureError)) throw error;
    log.warn({ errorType: errorKind(error.cause) }, "preview_render.retry_with_software");
    await rm(destination, { force: true });
    await renderPreview(url, destination, executablePath, "--disable-gpu");
    return { softwareFallback: true };
  }
}

async function renderPreview(
  url: URL,
  destination: string,
  executablePath: string,
  gpuFlag: "--enable-gpu" | "--disable-gpu",
) {
  const browser = await capture(
    puppeteer.launch({
      executablePath,
      headless: /chrome-headless-shell(?:\.exe)?$/i.test(executablePath) ? "shell" : true,
      pipe: true,
      protocolTimeout: 45_000,
      args: ["--disable-background-networking", gpuFlag],
    }),
  );
  try {
    const page = await capture(browser.newPage());
    const base = new URL(".", url).href;
    await capture(page.setRequestInterception(true));
    page.on("request", (request) =>
      request.method() === "GET" &&
      request.url().startsWith(base) &&
      request.frame() === page.mainFrame()
        ? request.continue()
        : request.abort(),
    );
    await capture(page.goto(url.href, { waitUntil: "domcontentloaded" }));
    const timelineReady = () =>
      page.evaluate(() => {
        const canvas = document.querySelector("canvas[data-bestgen-video-preview]");
        const root = canvas?.closest<HTMLElement>("[data-composition-id]");
        const id = root?.dataset.compositionId;
        const timelines = (window as Window & { __timelines?: Record<string, unknown> })
          .__timelines;
        return Boolean(id && timelines?.[id]);
      });
    const deadline = Date.now() + 10_000;
    while (!(await capture(timelineReady()))) {
      if (Date.now() >= deadline) throw new Error("Холст композиции не готов к отрисовке.");
      await Bun.sleep(200);
    }

    const renderer = await capture(
      page.evaluateHandle(
        async (fps, maxDimension) => {
          const source = document.querySelector<HTMLCanvasElement>(
            "canvas[data-bestgen-video-preview]",
          );
          const id = source?.closest<HTMLElement>("[data-composition-id]")?.dataset.compositionId;
          const timelines = (
            window as Window & {
              __timelines?: Record<string, { duration(): number; seek(time: number): void }>;
            }
          ).__timelines;
          const timeline = id && timelines?.[id];
          if (!source || !timeline) throw new Error("Холст композиции не найден.");
          const duration = timeline.duration();
          if (!Number.isFinite(duration) || duration <= 0 || !source.width || !source.height)
            throw new Error("Проверьте размер холста и длительность композиции.");
          const canvas = document.createElement("canvas");
          const scale = Math.min(1, maxDimension / Math.max(source.width, source.height));
          canvas.width = Math.max(2, Math.round((source.width * scale) / 2) * 2);
          canvas.height = Math.max(2, Math.round((source.height * scale) / 2) * 2);
          const context = canvas.getContext("2d", { alpha: false });
          if (!context) throw new Error("Canvas 2D недоступен.");
          const config: VideoEncoderConfig = {
            codec: "vp8",
            width: canvas.width,
            height: canvas.height,
            bitrate: 850_000,
            framerate: fps,
            latencyMode: "realtime",
            hardwareAcceleration: "prefer-software",
          };
          if (!(await VideoEncoder.isConfigSupported(config)).supported)
            throw new Error("Кодирование WebM недоступно в Chromium.");
          let problem: Error | undefined;
          const frames: Frame[] = [];
          const encoder = new VideoEncoder({
            output(chunk) {
              const bytes = new Uint8Array(chunk.byteLength);
              chunk.copyTo(bytes);
              frames.push({
                data: bytes.toBase64(),
                type: chunk.type,
                timestamp: chunk.timestamp,
                duration: chunk.duration ?? Math.round(1_000_000 / fps),
              });
            },
            error(error) {
              problem = error;
            },
          });
          encoder.configure(config);
          return {
            width: canvas.width,
            height: canvas.height,
            frameCount: Math.ceil(duration * fps),
            async render(start: number, end: number) {
              for (let index = start; index < end; index++) {
                timeline.seek(index / fps);
                context.drawImage(source, 0, 0, canvas.width, canvas.height);
                const timestamp = Math.round((index * 1_000_000) / fps);
                const next = Math.round(Math.min(duration, (index + 1) / fps) * 1_000_000);
                const frame = new VideoFrame(canvas, {
                  timestamp,
                  duration: Math.max(1, next - timestamp),
                });
                try {
                  encoder.encode(frame, { keyFrame: index % fps === 0 });
                } finally {
                  frame.close();
                }
              }
              await encoder.flush();
              if (problem) throw problem;
              return frames.splice(0);
            },
            close() {
              encoder.close();
            },
          };
        },
        frameRate,
        maxPreviewDimension,
      ),
    );

    const { frameCount, width, height } = await capture(
      renderer.evaluate(({ frameCount, width, height }) => ({ frameCount, width, height })),
    );
    const stream = new EncodedVideoPacketSource("vp8");
    const output = new Output({
      format: new WebMOutputFormat(),
      target: new FilePathTarget(destination),
    });
    output.addVideoTrack(stream, { frameRate });
    await output.start();
    try {
      for (let start = 0; start < frameCount; start += frameRate) {
        const end = Math.min(start + frameRate, frameCount);
        const frames = await capture(
          renderer.evaluate((value, from, to) => value.render(from, to), start, end),
        );
        if (frames.length !== end - start)
          throw new PreviewCaptureError("Chromium пропустил кадры предпросмотра.");
        for (const frame of frames) {
          await stream.add(
            new EncodedPacket(
              Buffer.from(frame.data, "base64"),
              frame.type,
              frame.timestamp / 1e6,
              frame.duration / 1e6,
            ),
            frame.timestamp === 0
              ? { decoderConfig: { codec: "vp8", codedWidth: width, codedHeight: height } }
              : undefined,
          );
        }
      }
      await capture(renderer.evaluate((value) => value.close()));
      await output.finalize();
    } finally {
      if (output.state === "started") await output.cancel();
    }
  } finally {
    await browser.close().catch((error: unknown) => {
      log.warn({ errorType: errorKind(error) }, "preview_render.browser_close_failed");
    });
  }
}
