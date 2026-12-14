import { componentId } from "@a2ui/web_core/v1_0";
import { z } from "zod";
import type { surfaceComponents } from "../message";

const label = z.string().trim().min(1).max(300);
const path = z.string().regex(/^\/approved\/[A-Za-z][A-Za-z0-9_-]{0,79}$/);
const binding = z.union([z.object({ path }).strict(), z.object({ "@path": path }).strict()]);
export const reviewBinding = z.union([
  z.object({ path: z.literal("/approved") }).strict(),
  z.object({ "@path": z.literal("/approved") }).strict(),
]);
export const reviewBindings = z.object({ approved: reviewBinding }).strict();

export const reviewComponents = {
  Accordion: {
    name: "Accordion",
    schema: z.object({ title: label, child: componentId() }).strict(),
  },
  Checkbox: { name: "Checkbox", schema: z.object({ label, value: binding }).strict() },
  Markdown: {
    name: "Markdown",
    schema: z.object({ text: z.string().trim().min(1).max(4000) }).strict(),
  },
  Alert: { name: "Alert", schema: z.object({ text: z.string().trim().min(1).max(4000) }).strict() },
  Divider: { name: "Divider", schema: z.object({}).strict() },
} as const;

export const reviewValues = z
  .object({
    approved: z.record(z.string(), z.boolean()),
  })
  .strict();
export type ReviewValues = z.infer<typeof reviewValues>;

export function reviewForm(nodes: ReturnType<typeof surfaceComponents>) {
  const boxes = nodes.filter(({ component }) => component === "Checkbox");
  if (!boxes.length) return undefined;
  const options = boxes.map(({ label: name, value }) => {
    const box = reviewComponents.Checkbox.schema.parse({ label: name, value });
    const path = "path" in box.value ? box.value.path : box.value["@path"];
    return { id: path.slice("/approved/".length), label: box.label };
  });
  if (new Set(options.map(({ id }) => id)).size !== options.length)
    throw new Error("Каждое замечание должно иметь отдельную привязку.");
  function validate(input: unknown, allowEmpty = false) {
    const values = reviewValues.parse(input);
    if (
      Object.keys(values.approved).length !== options.length ||
      options.some(({ id }) => typeof values.approved[id] !== "boolean")
    )
      throw new Error("Выберите актуальные замечания заново.");
    const selected = options.filter(({ id }) => values.approved[id]);
    if (!selected.length && !allowEmpty) throw new Error("Выберите хотя бы одно замечание.");
    return { values, selected };
  }
  return {
    options,
    validate,
    replyText(instruction: string, input: unknown, allowEmpty = false) {
      const { selected } = validate(input, allowEmpty);
      return [instruction, ...selected.map(({ label, id }) => `- ${label} (${id})`)].join("\n");
    },
  };
}
