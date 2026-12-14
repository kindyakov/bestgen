import type { InteractiveSnapshot } from "@bestgen/interactive-chat/message";
import type { InteractiveResources } from "../surface/surface-interaction";

export function interactiveMediaUrl(
  kind: "image" | "html" | "audio",
  key: string,
  chatPath?: string,
  resources?: InteractiveResources,
  snapshots?: Record<string, InteractiveSnapshot>,
) {
  if (resources && Object.hasOwn(resources.media, key)) return resources.media[key];
  const saved = snapshots?.[key];
  if (
    chatPath &&
    saved &&
    "mediaId" in saved &&
    saved.kind === kind &&
    /^[a-f0-9]{64}\.[a-z]+$/.test(saved.mediaId)
  )
    return `/api/bestgen${chatPath}/interactive-media/${saved.mediaId}`;
}
