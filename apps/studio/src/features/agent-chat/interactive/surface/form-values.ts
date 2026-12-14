import { useSignalValue } from "@a2ui/react";
import type { DataModel } from "@a2ui/web_core";
import {
  type AnimationValues,
  directionPath,
  durationPath,
  smoothPath,
} from "@bestgen/interactive-chat/animation";
import { assetPath, choicePath, colorPath, commentPath } from "@bestgen/interactive-chat/catalog";
import { sceneCommentPath, sceneIdPath } from "@bestgen/interactive-chat/storyboard";

export const sceneRemarksPath = "/sceneRemarks";

export function useChoiceValues(model: DataModel) {
  const choice = useSignalValue(model.getSignal<string>(choicePath)) ?? "";
  const comment = useSignalValue(model.getSignal<string>(commentPath)) ?? "";
  const color = useSignalValue(model.getSignal<string>(colorPath)) || undefined;
  const asset = useSignalValue(model.getSignal<string>(assetPath)) || undefined;
  return { choice, comment, color, asset };
}

export function useAnimationValues(model: DataModel) {
  const duration = useSignalValue(model.getSignal<number>(durationPath));
  const direction = useSignalValue(model.getSignal<AnimationValues["direction"]>(directionPath));
  const smooth = useSignalValue(model.getSignal<boolean>(smoothPath));
  if (typeof duration === "number" && direction && typeof smooth === "boolean")
    return { duration, direction, smooth };
}

export function useStoryboardValues(model: DataModel) {
  const sceneId = useSignalValue(model.getSignal<string>(sceneIdPath)) ?? "";
  const comment = useSignalValue(model.getSignal<string>(sceneCommentPath)) ?? "";
  return { sceneId, comment };
}
