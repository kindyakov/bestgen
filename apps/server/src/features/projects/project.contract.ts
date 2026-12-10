import { z } from "@hono/zod-openapi";

export const projectVariantSchema = z.object({
  name: z.string(),
  projectFolder: z.string(),
  projectName: z.string(),
});

export const openProjectSchema = z.object({
  projectId: z.string(),
  name: z.string(),
  folder: z.string(),
  files: z.array(z.string()),
  revision: z.string(),
  previewUrl: z.string(),
  videoPreviewUrl: z.string().optional(),
  variant: projectVariantSchema.optional(),
});
