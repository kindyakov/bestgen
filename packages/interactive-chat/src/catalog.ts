import { Catalog } from "@a2ui/web_core";
import { componentId, markChildRef } from "@a2ui/web_core/v1_0";
import { z } from "zod";
import { animationBindings, animationFields } from "./animation";
import { reviewBindings, reviewComponents } from "./review";
import { storyboardBindings, storyboardComponents } from "./storyboard";
import { assetPath, binding, choiceId, colorPath, label, styleComponents } from "./style-catalog";
import { audioComponent } from "./voice";

export { applyStyleAction, assetPath, colorPath, hexColor, hexPattern } from "./style-catalog";

export const choicePath = "/choice";
export const commentPath = "/comment";
export const maxCommentLength = 2000;
// Includes every permitted review item, its ID and the full instruction.
export const maxInteractiveReplyLength = 20_000;

const appearanceScale = z.enum(["small", "medium", "large"]);
const surfaceAppearance = z.object({
  color: z
    .string()
    .regex(/^(?:panel|raised|accent|#[0-9a-fA-F]{6})$/)
    .optional()
    .describe(
      "Studio theme color (panel, raised, accent) or a six-digit HEX color. Studio picks a readable text color.",
    ),
  size: appearanceScale.optional().describe("Size of the button or maximum width of the card."),
  padding: appearanceScale.optional().describe("Space inside the button or card."),
  radius: z.enum(["none", "small", "medium", "large"]).optional().describe("Corner radius."),
});
export type SurfaceAppearance = z.infer<typeof surfaceAppearance>;

const buttonSchema = z
  .object({
    ...surfaceAppearance.shape,
    label,
    final: z.boolean().optional().describe("False leaves the card active for another reply."),
    action: z
      .object({
        event: z
          .object({
            name: z
              .string()
              .regex(/^[A-Za-z][A-Za-z0-9_-]{0,79}$/)
              .refine((name) => name !== "apply_style"),
            userMessage: z
              .string()
              .trim()
              .min(1)
              .max(1000)
              .describe("Full instruction visible to the author before sending."),
            context: z.union([
              z
                .object({
                  choice: binding(choicePath),
                  comment: binding(commentPath),
                  color: binding(colorPath).optional(),
                  asset: binding(assetPath).optional(),
                })
                .strict(),
              animationBindings,
              reviewBindings,
              storyboardBindings,
            ]),
          })
          .strict(),
      })
      .strict(),
  })
  .strict();

export const components = {
  ...animationFields,
  ...reviewComponents,
  ...styleComponents,
  ...storyboardComponents,
  Column: {
    name: "Column",
    schema: z
      .object({ children: markChildRef(z.array(componentId()).min(1), "child-list") })
      .strict(),
  },
  Card: {
    name: "Card",
    schema: surfaceAppearance.extend({ child: componentId() }).strict(),
  },
  Text: {
    name: "Text",
    schema: z
      .object({
        text: z.string().trim().min(1).max(4000),
        variant: z.enum(["heading", "body"]).optional(),
      })
      .strict(),
  },
  RadioGroup: {
    name: "RadioGroup",
    schema: z
      .object({
        label,
        options: z
          .array(z.object({ label, value: choiceId }).strict())
          .min(2)
          .max(12),
        value: binding(choicePath).describe("Bind to $/choice."),
      })
      .strict(),
  },
  TextArea: {
    name: "TextArea",
    schema: z
      .object({ label, value: binding(commentPath).describe("Bind to $/comment.") })
      .strict(),
  },
  Button: {
    name: "Button",
    schema: buttonSchema,
  },
  IconButton: {
    name: "IconButton",
    schema: buttonSchema.extend({ icon: z.enum(["send", "check", "arrow-right"]) }),
  },
  Badge: {
    name: "Badge",
    schema: z.strictObject({ label, tone: z.enum(["neutral", "success", "warning"]).optional() }),
  },
  Audio: audioComponent,
} as const;

export function interactiveButtons(nodes: { component: string; id: string }[]) {
  return nodes.flatMap(({ id: _id, component, ...props }) => {
    if (component === "Button") return [components.Button.schema.parse(props)];
    if (component === "IconButton") return [components.IconButton.schema.parse(props)];
    return [];
  });
}

export const catalog = new Catalog(
  "https://bestgen.local/a2ui/chat/v1",
  "1.0",
  Object.values(components),
  [],
);
