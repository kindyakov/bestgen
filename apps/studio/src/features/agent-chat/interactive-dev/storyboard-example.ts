import { storyboardExample } from "@bestgen/interactive-chat/examples/storyboard";
import type { InteractiveResources } from "../interactive/surface/surface-interaction";

export const storyboardStandExample = {
  name: "Замечание к сцене",
  components: ["Tabs", "ScenePreview", "Video", "TextField", "Icon", "Progress"],
  source: storyboardExample,
};

export const storyboardDemoScenes = {
  "opening-a": { text: "Первый кадр", color: "#1a529b" },
  "opening-b": { text: "Второй кадр", color: "#ad3d44" },
};

export const storyboardDemoResources: InteractiveResources["storyboard"] = {
  scenes: storyboardDemoScenes,
  video: {
    "assets/rough-cut.webm":
      "data:video/webm;base64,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",
  },
};
