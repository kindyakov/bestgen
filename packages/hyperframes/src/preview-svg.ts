// farScenes skips paint, but the WAAPI adapter still seeks every SVG animation.
// Only suspend dense, isolated decorative layers in flat CSS compositions.
export const previewSvg = `
<script>
(() => {
  const layers = [];
  for (const scene of document.querySelectorAll("[data-composition-id][data-no-timeline] > .clip[data-bestgen-scene][data-start][data-duration]")) {
    if (getComputedStyle(scene).position !== "absolute") continue;
    for (const svg of scene.querySelectorAll("svg")) {
      if (svg.ownerSVGElement || svg.querySelector("foreignObject,script") ||
          getComputedStyle(svg).position !== "absolute") continue;
      const animations = svg.getAnimations({subtree:true});
      if (animations.length >= 64 && animations.every(a => a instanceof CSSAnimation))
        layers.push({scene,animations,suspended:false});
    }
  }
  if (!layers.length) return;

  function sync(time) {
    for (const layer of layers) {
      const hidden = layer.scene.style.visibility === "hidden";
      // When all animations were idle, WAAPI can stop discovering handles.
      // Keep native timing whenever the layer has already advanced.
      if (hidden === layer.suspended &&
          (hidden || Math.abs(layer.animations[0].currentTime - time * 1000) < 0.01)) continue;
      layer.suspended = hidden;
      for (const animation of layer.animations) {
        if (hidden) animation.cancel();
        else {
          // Reuse the same handles so HyperFrames retains their WAAPI baseline.
          if (animation.playState !== "paused") animation.pause();
          animation.currentTime = time * 1000;
        }
      }
    }
  }
  addEventListener("hf-seek", ({detail}) => queueMicrotask(() => sync(detail.time)));
  let pending = false;
  let lastFrame = -Infinity;
  addEventListener("message", event => {
    const data = event.data;
    if (event.source !== parent || data?.source !== "hf-parent" || data.type !== "control") return;
    // Keep parent ticks as a fallback when Chromium throttles local frames.
    if (data.action === "tick") {
      if (performance.now() - lastFrame < 50) event.stopImmediatePropagation();
      if (!pending) {
        pending = true;
        requestAnimationFrame(() => { pending = false; lastFrame = performance.now(); });
      }
    }
  },true);
})();
</script>`;
