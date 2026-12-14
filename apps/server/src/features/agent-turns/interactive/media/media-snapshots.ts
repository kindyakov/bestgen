import { createHash } from "node:crypto";
import { dirname, extname, posix, join } from "node:path";
import {
  interactiveMediaKey,
  surfaceComponents,
  type InteractiveMessage,
  type InteractiveSnapshot,
} from "@bestgen/interactive-chat/message";
import { voiceSamplesIn } from "@bestgen/interactive-chat/voice";
import { isEditableProjectPath, readProjectBytes } from "../../../projects/file-transaction";
import { writeProjectFile } from "../../../projects/project-files";
import { captureVoiceSamples, interactiveAudioTypes } from "./voice-samples";

export const imageTypes: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
};
const htmlType = "text/html; charset=utf-8";
const imageLimit = 3 * 1024 * 1024;
const htmlLimit = 512 * 1024;
const htmlPolicy =
  "sandbox; default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

export function safeMediaPath(file: string) {
  // eslint-disable-next-line no-control-regex -- Control characters are invalid in media paths.
  return isEditableProjectPath(file) && !/[\x00-\x1f?#%]/.test(file);
}

export async function captureInteractiveMedia(
  folder: string,
  directory: string,
  messages: InteractiveMessage["messages"],
  addressedComponents: ReadonlySet<string>,
  previous?: InteractiveMessage["snapshots"],
) {
  const sources = new Map<string, { kind: "image" | "html"; file: string; refresh: boolean }>();
  function add(kind: "image" | "html", value: unknown, refresh: boolean) {
    if (typeof value !== "string") throw new Error("Укажи относительный путь к файлу макета.");
    if (!safeMediaPath(value)) throw new Error("Файл макета должен находиться внутри варианта.");
    const key = interactiveMediaKey(kind, value);
    sources.set(key, { kind, file: value, refresh: refresh || Boolean(sources.get(key)?.refresh) });
  }
  const nodes = surfaceComponents(messages);
  for (const node of nodes) {
    const refresh = addressedComponents.has(node.id);
    if (node.component === "Image") add("image", node.src, refresh);
    if (node.component === "HtmlPreview") add("html", node.src, refresh);
    if (node.component === "BeforeAfter") {
      add("image", node.before, refresh);
      add("image", node.after, refresh);
    }
  }
  const voiceSamples = voiceSamplesIn(nodes);
  if (!sources.size && !voiceSamples.length) return;
  if (sources.size > 12) throw new Error("В одной карточке может быть до 12 файлов макетов.");
  const result: Record<string, InteractiveSnapshot> = await captureVoiceSamples(
    directory,
    voiceSamples,
    previous,
  );
  for (const [key, { file, kind, refresh }] of sources) {
    const captured = previous?.[key];
    if (captured && !refresh) {
      result[key] = captured;
      continue;
    }
    const extension = extname(file).toLowerCase().slice(1);
    result[key] = { unavailable: true };
    if (kind === "html" ? extension !== "html" : !Object.hasOwn(imageTypes, extension)) continue;
    const limit = kind === "html" ? htmlLimit : imageLimit;
    const bytes = await readProjectBytes(folder, file, limit + 1).catch(() => null);
    if (!bytes?.length || bytes.length > limit) continue;
    const payload =
      kind === "html" ? await staticHtml(folder, file, bytes.toString("utf8")) : bytes;
    const mediaId = `${createHash("sha256").update(payload).digest("hex")}.${extension}`;
    if (!(await writeProjectFile(directory, `interactive-media/${mediaId}`, payload)))
      throw new Error("Не удалось сохранить снимок макета.");
    result[key] = { mediaId, kind };
  }
  return result;
}

async function staticHtml(folder: string, file: string, source: string) {
  let bytesLeft = 4 * 1024 * 1024;
  const rewrite = new HTMLRewriter()
    .on(
      "script, iframe, frame, object, embed, link, meta[http-equiv], base, video, audio, source, animate, animateMotion, animateTransform, set",
      {
        element(node) {
          node.remove();
        },
      },
    )
    .on("img", {
      async element(node) {
        node.removeAttribute("srcset");
        const src = node.getAttribute("src");
        if (!src || src.startsWith("data:")) return;
        const path = posix.join(dirname(file).replaceAll("\\", "/"), src);
        const extension = extname(path).toLowerCase().slice(1);
        const mime = Object.hasOwn(imageTypes, extension) ? imageTypes[extension] : undefined;
        if (mime && safeMediaPath(src) && safeMediaPath(path) && bytesLeft > 0) {
          const bytes = await readProjectBytes(folder, path, bytesLeft + 1).catch(() => null);
          if (bytes?.length && bytes.length <= bytesLeft) {
            bytesLeft -= bytes.length;
            node.setAttribute("src", `data:${mime};base64,${bytes.toString("base64")}`);
            return;
          }
        }
        node.removeAttribute("src");
      },
    })
    .on("a, area, form", {
      element: (node) => {
        node.removeAttribute("href");
        node.removeAttribute("action");
      },
    });
  const markup = await rewrite.transform(new Response(source)).text();
  return `${markup}\n<style>*, *::before, *::after { animation-play-state: paused !important; transition: none !important; caret-color: transparent !important; }</style>`;
}

export async function interactiveMediaResponse(directory: string, mediaId: string) {
  const match = /^[a-f0-9]{64}\.(html|png|jpe?g|webp|avif|wav|mp3)$/.exec(mediaId);
  if (!match) return;
  const file = Bun.file(join(directory, "interactive-media", mediaId));
  if (!(await file.exists())) return;
  const extension = match[1]!;
  const mime =
    extension === "html"
      ? htmlType
      : extension === "wav" || extension === "mp3"
        ? interactiveAudioTypes[extension]
        : imageTypes[extension]!;
  return new Response(file, {
    headers: {
      "Content-Type": mime,
      "Content-Security-Policy": htmlPolicy,
      "Cache-Control": "private, max-age=31536000, immutable",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
