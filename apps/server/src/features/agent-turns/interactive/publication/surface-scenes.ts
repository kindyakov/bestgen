import { editableScenes } from "@bestgen/hyperframes/editing";
import { animationForm } from "@bestgen/interactive-chat/animation";
import { surfaceComponents, type InteractiveMessage } from "@bestgen/interactive-chat/message";
import { storyboardForm, type StoryboardScene } from "@bestgen/interactive-chat/storyboard";
import { readProjectBytes } from "../../../projects/file-transaction";

export async function collectSurfaceScenes(
  workspace: string,
  messages: InteractiveMessage["messages"],
): Promise<StoryboardScene[] | undefined> {
  const nodes = surfaceComponents(messages);
  const offered = storyboardForm(nodes);
  const motion = animationForm(nodes);
  if (!offered && !motion) return;
  const source = await readProjectBytes(workspace, "index.html");
  if (!source) throw new Error("Не удалось прочитать список сцен варианта.");
  const { scenes } = editableScenes(source.toString("utf8"));
  const named = scenes
    .map(({ id, name }, index) => ({ id, name, position: index + 1 }))
    .filter(({ id }) => offered?.includes(id) || motion?.scene === id);
  for (const id of offered ?? [motion!.scene]) {
    if (named.filter((scene) => scene.id === id).length !== 1)
      throw new Error(`Сцена «${id}» недоступна в этом варианте. Проверь список сцен Bestgen.`);
  }
  return offered ? named : undefined;
}
