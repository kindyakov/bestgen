import { withProjectFileMutation } from "../projects/file-transaction";
import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { editCanvasSource } from "@bestgen/hyperframes/editing";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { jsonBody, jsonResponse, problem } from "../../infrastructure/openapi";
import { openProjectSchema } from "../projects/project.contract";
import { writeProjectFile } from "../projects/project-files";
import { findProject, openProject, openSavedProject } from "../projects/project.service";
import { compositionSnapshot } from "./composition-revisions";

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

const route = createRoute({
  method: "patch",
  path: "/projects/{id}/canvas",
  request: { params: z.object({ id: z.string() }), body: jsonBody(patch) },
  responses: {
    200: jsonResponse(openProjectSchema, "Проект после правки кадра"),
    400: problem("Недопустимая правка"),
    403: problem("Требуется локальная студия"),
    404: problem("Элемент не найден"),
    409: problem("Исходник изменился"),
    422: problem("Правка не применена"),
  },
});
export function registerCanvasRoutes(api: OpenAPIHono) {
  api.openapi(route, async (c) => {
    if (!allowsLocalRequest(c.req.header("Origin")))
      return c.json({ message: "Откройте редактор в Bestgen." }, 403);
    const { id } = c.req.valid("param");
    const { revision, target, change } = c.req.valid("json");
    const project = findProject(id);
    const snapshot = compositionSnapshot(id, revision);
    if (!project || !snapshot) return c.json({ message: "Обновите превью проекта." }, 404);
    try {
      const current = await openProject(project.folder, { refreshOnly: true });
      if (current.revision !== revision)
        return c.json({ message: "Композиция изменилась. Обновите превью." }, 409);
      const matches = [];
      for (const file of current.files.filter((name) => /\.html?$/i.test(name))) {
        const source = await readFile(join(snapshot, file), "utf8");
        const updated = editCanvasSource(source, target, change);
        if (updated !== undefined) matches.push({ file, source, updated });
      }
      if (matches.length !== 1)
        return c.json({ message: "Не удалось однозначно найти элемент в исходном HTML." }, 404);
      const [{ file, source, updated }] = matches as [(typeof matches)[number]];
      const savingAt = performance.now();
      if (
        !(await withProjectFileMutation(project.folder, () =>
          writeProjectFile(project.folder, file, updated, source),
        ))
      )
        return c.json({ message: "Исходник изменился во время сохранения." }, 409);
      return c.json(await openSavedProject(project.folder, "canvas", savingAt), 200);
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
