import { surfaceComponents, type InteractiveMessage } from "@bestgen/interactive-chat/message";
import { storyboardForm } from "@bestgen/interactive-chat/storyboard";
import { storyboardDemoScenes } from "./storyboard-example";
import type { Name } from "./catalog";

type Surface = Pick<InteractiveMessage, "surfaceId" | "messages">;

// Compile a valid chat message first, then display just the requested subtree on the stand.
export function preview(surface: Surface, name?: Name): InteractiveMessage {
  const nodes = surfaceComponents(surface.messages);
  const scenes = storyboardForm(nodes)?.map((id, index) => ({
    id,
    position: index + 1,
    name: Object.hasOwn(storyboardDemoScenes, id) ? "Заставка" : id,
  }));
  const message = { ...surface, scenes, session: { sessionId: "demo", conversation: 0 } };
  if (!name) return message;
  const selected = nodes.find((node) => node.component === name);
  if (!selected) throw new Error("В примере отсутствует компонент " + name);
  if (selected.id === "root") return message;
  const root = { ...selected, id: "root" };
  // A standalone row is a layout, not an entire animation form.
  if (name === "Row") delete root.motionScene;
  const group = nodes.find((node) => node.component === "RadioGroup");
  const withChoice = group && (name === "ApplyStyle" || name === "Button" || name === "IconButton");
  const children = nodes.filter((node) => node.id !== "root" && (withChoice || node !== selected));
  const projected = withChoice
    ? { id: "root", component: "Column", children: [group.id, selected.id] }
    : root;
  const wire = surface.messages.map((m) =>
    "createSurface" in m
      ? { ...m, createSurface: { ...m.createSurface, components: [projected, ...children] } }
      : m,
  );
  const visible = surfaceComponents(wire);
  return {
    ...message,
    messages: wire.map((m) =>
      "createSurface" in m
        ? { ...m, createSurface: { ...m.createSurface, components: visible } }
        : m,
    ),
  };
}
