import {
  editableScenes,
  maxTimelineSeconds,
  parseEditableTimeline,
} from "@bestgen/hyperframes/editing";

import { z } from "zod";
import { motionCatalog } from "../../compositions/motion/catalog";
import {
  applyCompositionMotion,
  reconcileSceneTransitions,
} from "../../compositions/motion/source";
import { motionChange } from "../../compositions/motion/types";
const sceneIdSchema = z.string().min(1).max(200);
const seconds = z.number().finite().min(0.001).max(maxTimelineSeconds);
const sceneCommand = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list_scenes") }),
  z.strictObject({
    action: z.literal("add_scene"),
    operationId: z.uuid(),
    duration: seconds,
    after: sceneIdSchema.optional(),
    name: z.string().trim().min(1).max(160).optional(),
  }),
  z.strictObject({ action: z.literal("remove_scene"), scene: sceneIdSchema }),
  z.strictObject({
    action: z.literal("set_scene_duration"),
    scene: sceneIdSchema,
    duration: seconds,
  }),
]);
export function createCompositionCommands(sceneId?: string) {
  const completedAdds = new Map<string, string>();

  return async function execute(
    input: { action?: string } | null,
    source: string,
    save: (updated: string) => Promise<void>,
  ) {
    if (input?.action === "list") {
      return {
        effects: motionCatalog.filter(({ kind }) => !sceneId || kind === "preset"),
        scenes: parseEditableTimeline(source).elements.filter(
          (clip) => clip.type === "scene" && (!sceneId || clip.id === sceneId),
        ),
      };
    }
    const command = sceneCommand.safeParse(input);
    if (command.success) {
      if (sceneId) throw new Error("Для управления структурой откройте правку всего ролика.");
      const sequence = editableScenes(source);
      if (command.data.action === "list_scenes")
        return { duration: sequence.duration, scenes: sequence.scenes };
      const change = command.data;
      if (change.action === "add_scene" && completedAdds.has(change.operationId)) {
        if (completedAdds.get(change.operationId) !== JSON.stringify(change))
          throw new Error("Идентификатор операции уже использован для другой вставки.");
        return { duration: sequence.duration, scenes: sequence.scenes, replayed: true };
      }
      const updated = reconcileSceneTransitions(source, sequence.edit(change));
      const result = editableScenes(updated);
      result.validate();
      const difference =
        change.action === "add_scene" ? 1 : change.action === "remove_scene" ? -1 : 0;
      if (result.scenes.length !== sequence.scenes.length + difference)
        throw new Error("Не удалось сохранить структуру сцен. Проверьте разметку клипов.");
      await save(updated);
      if (change.action === "add_scene")
        completedAdds.set(change.operationId, JSON.stringify(change));
      return { duration: result.duration, scenes: result.scenes };
    }
    if (input?.action !== "apply")
      throw new Error("Проверьте команду, ID сцены и длительность в секундах.");
    const change = motionChange.safeParse(input);
    if (!change.success) throw new Error("Проверь параметры команды apply.");
    if (sceneId && (change.data.scene !== sceneId || change.data.kind !== "preset"))
      throw new Error("Эта команда доступна только для анимации выбранной сцены.");
    const updated = applyCompositionMotion(source, change.data);
    await save(updated);
    return { applied: change.data };
  };
}
