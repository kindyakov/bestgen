export { bundleToSingleHtml } from "@hyperframes/core/compiler";
export { getHyperframeRuntimeScript } from "@hyperframes/core/runtime-script";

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
