import type { StoryboardScene } from "@bestgen/interactive-chat/storyboard";
import type { OpenProject } from "@/shared/api/projects";
import type { animationForm } from "@bestgen/interactive-chat/animation";
import { useSignalValue } from "@a2ui/react";
import type { DataModel } from "@a2ui/web_core";
import type { reviewForm } from "@bestgen/interactive-chat/review";
import { assetPath, choicePath, colorPath, commentPath } from "@bestgen/interactive-chat/catalog";
import type { InteractiveAsset, InteractiveMessage } from "@bestgen/interactive-chat/message";
import type { VoiceSample } from "@bestgen/interactive-chat/voice";
import { createContext } from "react";

export type MediaView = { kind: "html" | "image"; title: string; url: string };

export type InteractiveResources = {
  media: Readonly<Record<string, string>>;
  assets: (InteractiveAsset & { url: string })[];
  storyboard?: {
    scenes: Readonly<Record<string, { text: string; color: string }>>;
    video: Readonly<Record<string, string>>;
  };
};

export type StoryboardProject = Pick<
  OpenProject,
  "projectId" | "revision" | "previewUrl" | "files"
>;

export const SurfaceInteraction = createContext<{
  disabled: boolean;
  readOnly: boolean;
  labels: ReadonlyMap<string, string>;
  voices?: ReadonlyMap<string, { voice: VoiceSample; url?: string }>;
  onVoicePlaying?: (audio: HTMLAudioElement) => void;
  onVoiceError?: (url: string) => void;
  review?: ReturnType<typeof reviewForm>;
  motion?: ReturnType<typeof animationForm>;
  scenes?: StoryboardScene[];
  project?: StoryboardProject;
  openScenePreview?: string;
  onOpenScenePreview?: (sceneId: string | undefined) => void;
  variantName?: string;
  busy?: boolean;
  rich?: boolean;
  resources?: InteractiveResources;
  chatPath?: string;
  snapshots?: InteractiveMessage["snapshots"];
  assets?: InteractiveAsset[];
  assetIssue?: string;
  selectedAssetImage?: string;
  responseAssetLabel?: string;
  responseAction?: string;
  onView?: (media: MediaView, trigger: HTMLElement) => void;
}>({ disabled: true, readOnly: false, labels: new Map() });

export function useChoiceValues(model: DataModel) {
  const choice = useSignalValue(model.getSignal<string>(choicePath)) ?? "";
  const comment = useSignalValue(model.getSignal<string>(commentPath)) ?? "";
  const color = useSignalValue(model.getSignal<string>(colorPath)) || undefined;
  const asset = useSignalValue(model.getSignal<string>(assetPath)) || undefined;
  return { choice, comment, color, asset };
}
