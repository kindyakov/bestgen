import { createComponentImplementation } from "@a2ui/react";
import {
  maxSceneCommentLength,
  sceneCommentPath,
  sceneIdPath,
  storyboardComponents,
  storyboardSceneLabel,
} from "@bestgen/interactive-chat/storyboard";
import { textControl, fieldLabel } from "../surface/controls";
import { Input } from "@ui-sdk/react/input";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { Check, Clapperboard, Info, MessageSquare } from "lucide-react";
import { useContext, useState } from "react";
import { projectFileUrl } from "@/shared/api/projects";
import { sceneRemarksPath, useStoryboardValues } from "../surface/form-values";
import { SurfaceInteraction } from "../surface/surface-interaction";
import { StoryboardPreview, StoryboardProgress } from "../media/storyboard-preview";

const icons = { film: Clapperboard, message: MessageSquare, info: Info, check: Check };

export const storyboardImplementations = {
  Tabs: createComponentImplementation(
    storyboardComponents.Tabs,
    ({ props, context, buildChild }) => {
      const { scenes = [], disabled, readOnly } = useContext(SurfaceInteraction);
      const model = context.dataContext.dataModel;
      const { sceneId } = useStoryboardValues(model);
      return (
        <Tabs
          value={sceneId || null}
          activation="manual"
          onValueChange={(next) => {
            if (!next || disabled || readOnly) return;
            const remarks = model.get<Record<string, string>>(sceneRemarksPath) ?? {};
            model.set(sceneCommentPath, Object.hasOwn(remarks, next) ? remarks[next] : "");
            model.set(sceneIdPath, next);
          }}
        >
          <TabsList
            aria-label={props.label}
            className="mb-3 flex gap-1 overflow-x-auto rounded-lg border border-edge bg-canvas p-1"
          >
            {scenes.map((scene) => (
              <TabsTab
                key={scene.id}
                value={scene.id}
                disabled={scene.id !== sceneId && (disabled || readOnly)}
                className="shrink-0 grow cursor-pointer rounded-md px-3 py-2 text-xs text-subtle hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-focus data-selected:bg-raised data-selected:font-semibold data-selected:text-focus"
              >
                {storyboardSceneLabel(scene)}
              </TabsTab>
            ))}
          </TabsList>
          {scenes.map(({ id }) => (
            <TabsPanel key={id} value={id} className="min-w-0">
              {id === sceneId && buildChild(props.child)}
            </TabsPanel>
          ))}
        </Tabs>
      );
    },
  ),
  ScenePreview: createComponentImplementation(storyboardComponents.ScenePreview, ({ context }) => {
    const { scenes, project, resources, openScenePreview, onOpenScenePreview } =
      useContext(SurfaceInteraction);
    const { sceneId } = useStoryboardValues(context.dataContext.dataModel);
    const scene = scenes?.find(({ id }) => id === sceneId);
    if (!scene) return <p role="status">Сцена недоступна.</p>;
    const samples = resources?.storyboard?.scenes;
    return (
      <StoryboardPreview
        key={sceneId}
        project={project}
        sceneId={sceneId}
        open={openScenePreview === sceneId}
        onOpenChange={(open) => onOpenScenePreview?.(open ? sceneId : undefined)}
        title={storyboardSceneLabel(scene)}
        sample={samples && Object.hasOwn(samples, sceneId) ? samples[sceneId] : undefined}
      />
    );
  }),
  TextField: createComponentImplementation(storyboardComponents.TextField, ({ props, context }) => {
    const { disabled, readOnly } = useContext(SurfaceInteraction);
    const model = context.dataContext.dataModel;
    const { sceneId, comment } = useStoryboardValues(model);
    return (
      <label className={"grid min-w-0 gap-1.5 " + fieldLabel}>
        {props.label}
        {readOnly ? (
          <span className="text-sm font-normal text-ink">{comment || "Без замечания"}</span>
        ) : (
          <Input
            aria-label={props.label}
            className={textControl}
            placeholder="Введите замечание…"
            maxLength={maxSceneCommentLength}
            value={comment}
            disabled={disabled}
            onValueChange={(value) => {
              const remarks = model.get<Record<string, string>>(sceneRemarksPath) ?? {};
              model.set(sceneRemarksPath, { ...remarks, [sceneId]: value });
              model.set(sceneCommentPath, value);
            }}
          />
        )}
      </label>
    );
  }),
  Video: createComponentImplementation(storyboardComponents.Video, ({ props }) => {
    const { project, resources } = useContext(SurfaceInteraction);
    const demo = resources?.storyboard?.video;
    const url =
      demo && Object.hasOwn(demo, props.src)
        ? demo[props.src]
        : project?.files.includes(props.src) && /\.(?:mp4|webm)$/i.test(props.src)
          ? projectFileUrl(project.previewUrl, props.src)
          : undefined;
    return <VariantVideo key={url} url={url} label={props.label} />;
  }),
  Icon: createComponentImplementation(storyboardComponents.Icon, ({ props }) => {
    const Icon = icons[props.name];
    return (
      <span className="inline-flex items-center gap-2 text-[13px] font-medium text-subtle [&>svg]:text-focus">
        <Icon size={16} aria-hidden="true" />
        {props.label}
      </span>
    );
  }),
  Progress: createComponentImplementation(storyboardComponents.Progress, ({ props }) => (
    <StoryboardProgress {...props} />
  )),
};

function VariantVideo({ url, label }: { url?: string; label: string }) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  if (!url || status === "error")
    return (
      <p role="status" className="text-xs text-subtle">
        {label} · Видео недоступно
      </p>
    );
  return (
    <figure className="grid min-w-0 gap-1.5">
      <figcaption className="text-[13px] font-semibold">{label}</figcaption>
      {status === "loading" && <StoryboardProgress label="Загрузка видео…" />}
      <video
        aria-label={label}
        className="max-h-72 w-full rounded-xl border border-edge bg-black"
        src={url}
        controls
        playsInline
        preload="metadata"
        onLoadedMetadata={() => setStatus("ready")}
        onError={() => setStatus("error")}
      />
    </figure>
  );
}
