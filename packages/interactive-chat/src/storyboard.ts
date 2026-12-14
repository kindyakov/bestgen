import { componentId } from "@a2ui/web_core/v1_0";
import { z } from "zod";
import type { surfaceComponents } from "./message";
import { binding, label } from "./style-catalog";

export const sceneIdPath = "/sceneId";
export const sceneCommentPath = "/comment";
export const maxSceneIdLength = 200;
export const maxSceneCommentLength = 2000;

const sceneId = z.string().min(1).max(maxSceneIdLength);
const sceneBinding = binding(sceneIdPath).describe("Bind to $/sceneId.");

export const storyboardComponents = {
  Tabs: {
    name: "Tabs",
    schema: z
      .object({
        label,
        scenes: z.array(sceneId).min(1).max(16).describe("Scene IDs from Bestgen's scene list."),
        value: sceneBinding,
        child: componentId(),
      })
      .strict(),
  },
  ScenePreview: {
    name: "ScenePreview",
    schema: z.object({ value: sceneBinding }).strict(),
  },
  TextField: {
    name: "TextField",
    schema: z
      .object({
        label,
        value: binding(sceneCommentPath).describe("Bind to $/comment."),
      })
      .strict(),
  },
  Video: {
    name: "Video",
    schema: z
      .object({
        label,
        src: z
          .string()
          .min(1)
          .max(512)
          .describe("Relative path to an MP4 or WebM in this variant."),
      })
      .strict(),
  },
  Icon: {
    name: "Icon",
    schema: z
      .object({ name: z.enum(["film", "message", "info", "check"]), label: label.optional() })
      .strict(),
  },
  Progress: {
    name: "Progress",
    schema: z.object({ label, value: z.number().min(0).max(100).optional() }).strict(),
  },
} as const;

export const storyboardBindings = z
  .object({ sceneId: sceneBinding, comment: binding(sceneCommentPath) })
  .strict();

const storyboardValues = z
  .object({ sceneId, comment: z.string().max(maxSceneCommentLength) })
  .strict();

export type StoryboardValues = z.infer<typeof storyboardValues>;
export type StoryboardScene = { id: string; name: string; position: number };

export function readStoryboardValues(value: unknown) {
  return storyboardValues.safeParse(value).data;
}

export function storyboardForm(nodes: ReturnType<typeof surfaceComponents>) {
  const tabs = nodes.filter(({ component }) => component === "Tabs");
  if (!tabs.length) return undefined;
  if (tabs.length !== 1) throw new Error("Добавь один компонент Tabs для раскадровки.");
  const [{ id: _id, component: _component, ...props }] = tabs;
  const { scenes } = storyboardComponents.Tabs.schema.parse(props);
  if (new Set(scenes).size !== scenes.length)
    throw new Error("Укажи уникальные идентификаторы сцен.");
  return scenes;
}

export function storyboardSceneLabel({ name, position }: StoryboardScene) {
  return `${position}. ${name}`;
}

export function storyboardReplyText(
  instruction: string,
  scenes: readonly StoryboardScene[],
  input: unknown,
) {
  const { sceneId, comment } = storyboardValues.parse(input);
  const scene = scenes.find(({ id }) => id === sceneId);
  if (!scene) throw new Error("Выберите сцену из списка карточки.");
  if (!comment.trim()) throw new Error("Введите замечание к сцене.");
  return [
    instruction,
    `Сцена: ${storyboardSceneLabel(scene)} (${scene.id})`,
    `Замечание: ${comment}`,
  ].join("\n");
}
