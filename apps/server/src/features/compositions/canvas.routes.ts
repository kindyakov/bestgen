import { type OpenAPIHono, z } from "@hono/zod-openapi";
import { editCanvasSource } from "@bestgen/hyperframes/editing";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { writeProjectFile } from "../projects/project-files";
import { findProject, openProject } from "../projects/project.service";
import { compositionFiles, compositionSnapshot } from "./composition-revisions";

const patch = z.object({
  revision: z.string(),
  target: z
    .object({ id: z.string().min(1).optional(), hfId: z.string().min(1).optional() })
    .refine((target) => target.id || target.hfId),
  change: z
    .object({
      text: z.string().max(8000).optional(),
      color: z
        .string()
        .regex(/^#[\da-f]{6}$/i)
        .optional(),
      offset: z.object({ x: z.number().finite(), y: z.number().finite() }).optional(),
      size: z.object({ width: z.number().positive(), height: z.number().positive() }).optional(),
      fontSize: z.number().min(1).max(500).optional(),
    })
    .refine((change) => Object.keys(change).length > 0),
});

export function registerCanvasRoutes(api: OpenAPIHono) {
  api.patch("/projects/:id/canvas", async (c) => {
    if (!allowsLocalRequest(c.req.header("Origin")))
      return c.json({ message: "Откройте редактор в Bestgen." }, 403);
    const id = c.req.param("id");
    const parsed = patch.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ message: "Недопустимая правка кадра." }, 400);
    const { revision, target, change } = parsed.data;
    const project = findProject(id);
    const snapshot = compositionSnapshot(id, revision);
    const files = compositionFiles(id, revision);
    if (!project || !snapshot || !files)
      return c.json({ message: "Обновите превью проекта." }, 404);
    try {
      const current = await openProject(project.folder);
      if (current.revision !== revision)
        return c.json({ message: "Композиция изменилась. Обновите превью." }, 409);
      const matches = [];
      for (const file of [...files].filter((name) => /\.html?$/i.test(name))) {
        const source = await readFile(join(snapshot, file), "utf8");
        const updated = editCanvasSource(source, target, change);
        if (updated !== undefined) matches.push({ file, source, updated });
      }
      if (matches.length !== 1)
        return c.json({ message: "Не удалось однозначно найти элемент в исходном HTML." }, 404);
      const [{ file, source, updated }] = matches as [(typeof matches)[number]];
      if (!(await writeProjectFile(project.folder, file, updated, source)))
        return c.json({ message: "Исходник изменился во время сохранения." }, 409);
      return c.json(await openProject(project.folder), 200);
    } catch (error) {
      return c.json(
        {
          message:
            error instanceof Error && error.message.startsWith("Этот элемент")
              ? error.message
              : "Не удалось сохранить правку кадра.",
        },
        422,
      );
    }
  });
}
