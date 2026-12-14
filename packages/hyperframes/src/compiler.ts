import { bundleToSingleHtml } from "@hyperframes/core/compiler";
import { previewSvg } from "./preview-svg";
import { parse } from "parse5";
import { attribute, find } from "./html-source";
export { bundleToSingleHtml };
export { getHyperframeRuntimeScript } from "@hyperframes/core/runtime-script";

// WAAPI records the elapsed CSS time at discovery for SVG and pseudo-elements.
// Start them paused so browser startup latency cannot move a cut in the MP4.
export function anchorSceneAnimations(html: string) {
  if (
    !html.includes("data-no-timeline") ||
    !html.includes("data-bestgen-scene") ||
    !/<svg\b/i.test(html)
  )
    return html;
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const root = find(
    doc,
    (el) =>
      attribute(el, "data-no-timeline") !== undefined && !!attribute(el, "data-composition-id"),
  );
  const at = find(doc, (el) => el.tagName === "head")?.sourceCodeLocation?.endTag?.startOffset;
  if (!root || at === undefined) return html;
  const scene = "[data-composition-id][data-no-timeline] > .clip[data-bestgen-scene]";
  const style = `<style>${scene} :is(svg,svg *),${scene}::before,${scene}::after,${scene} *::before,${scene} *::after{animation-play-state:paused!important}</style>`;
  return html.slice(0, at) + style + html.slice(at);
}

export async function bundlePreview(folder: string) {
  const html = await bundleToSingleHtml(folder, {
    runtime: "inline",
    inlineAssets: true,
    stampHfIds: true,
    sceneParts: true,
  });
  return html.includes("data-bestgen-scene") && /<svg\b/i.test(html) ? html + previewSvg : html;
}

// The opaque iframe owns the animation clock and any asynchronous seek work.
export const seekReadyScript = `<script>
addEventListener("message", (event) => {
  if (event.source !== parent || event.data?.type !== "bestgen:seek-ready") return;
  const port = event.ports[0];
  const target = event.data.time;
  if (!port || !Number.isFinite(target)) return;
  const deadline = performance.now() + 15000;
  async function check() {
    const time = window.__player?.getTime?.();
    if (time == null || Math.abs(time - target) <= 0.08) {
      try {
        await window.__hfWaitForSeekCompletion?.();
        requestAnimationFrame(() => { port.postMessage("ready"); port.close(); });
      } catch {
        port.postMessage("failed");
        port.close();
      }
    } else if (performance.now() < deadline) requestAnimationFrame(check);
    else { port.postMessage("failed"); port.close(); }
  }
  requestAnimationFrame(check);
});
</script>`;
