import { Catalog } from "@a2ui/web_core";
import { componentId, markChildRef } from "@a2ui/web_core/v1_0";
import { z } from "zod";
import { animationBindings, animationFields } from "./animation";
import { storyboardBindings, storyboardComponents } from "./storyboard";
import { assetPath, binding, choiceId, colorPath, label, styleComponents } from "./style-catalog";

export { applyStyleAction, assetPath, colorPath, hexColor, hexPattern } from "./style-catalog";

export const choicePath = "/choice";
export const commentPath = "/comment";
export const maxCommentLength = 2000;

export const components = {
  ...animationFields,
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
    schema: z.object({ child: componentId() }).strict(),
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
    schema: z
      .object({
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
                  storyboardBindings,
                ]),
              })
              .strict(),
          })
          .strict(),
      })
      .strict(),
  },
} as const;

export const catalog = new Catalog(
  "https://bestgen.local/a2ui/chat/v1",
  "1.0",
  Object.values(components),
  [],
);
