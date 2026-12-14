import { componentId, markChildRef } from "@a2ui/web_core/v1_0";
import { z } from "zod";

export const colorPath = "/color";
export const assetPath = "/asset";
export const applyStyleAction = "apply_style";
export const hexPattern = /^#[0-9a-f]{6}$/i;
export const hexColor = z.string().regex(hexPattern);
export const label = z.string().trim().min(1).max(300);
export const choiceId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
export const binding = <T extends string>(path: T) =>
  z.union([
    z.object({ path: z.literal(path) }).strict(),
    z.object({ "@path": z.literal(path) }).strict(),
  ]);

const projectMedia = z
  .string()
  .min(1)
  .max(300)
  .describe("Relative path to a file in the current variant, such as assets/atlas.png.");

export const styleComponents = {
  Grid: {
    name: "Grid",
    schema: z.strictObject({
      children: markChildRef(z.array(componentId()).min(1).max(12), "child-list"),
    }),
  },
  Image: {
    name: "Image",
    schema: z.strictObject({
      src: projectMedia,
      alt: label,
      useSelectedAsset: z.boolean().optional(),
    }),
  },
  HtmlPreview: {
    name: "HtmlPreview",
    schema: z.strictObject({ src: projectMedia, title: label }),
  },
  AssetPicker: {
    name: "AssetPicker",
    schema: z.strictObject({ label, value: binding(assetPath).describe("Bind to $/asset.") }),
  },
  ColorPicker: {
    name: "ColorPicker",
    schema: z.strictObject({ label, value: binding(colorPath).describe("Bind to $/color.") }),
  },
  BeforeAfter: {
    name: "BeforeAfter",
    schema: z.strictObject({ before: projectMedia, after: projectMedia, label }),
  },
  ApplyStyle: {
    name: "ApplyStyle",
    schema: z.strictObject({
      styles: z
        .record(choiceId, z.string().trim().min(1).max(4000))
        .describe(
          "Style document text keyed by each RadioGroup option value. Studio supplies the action label and variant.",
        ),
    }),
  },
} as const;
