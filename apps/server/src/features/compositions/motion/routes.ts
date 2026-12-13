import { withProjectFileMutation } from "../../projects/file-transaction";
import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { allowsLocalRequest } from "../../../infrastructure/local-origin";
import { jsonBody, jsonResponse, problem } from "../../../infrastructure/openapi";
import { openProjectSchema } from "../../projects/project.contract";
import { writeProjectFile } from "../../projects/project-files";
import { findProject, openProject, openSavedProject } from "../../projects/project.service";
import { compositionSnapshot, publishComposition } from "../composition-revisions";
import { motionCatalog } from "./catalog";
import { applyCompositionMotion } from "./source";
import { motionChange } from "./types";

const catalogRoute = createRoute({
  method: "get",
  path: "/motion",
  responses: {
    200: jsonResponse(
      z.object({
        effects: z.array(
          z.object({
            id: z.string(),
            kind: z.enum(["preset", "transition"]),
            name: z.string(),
            description: z.string(),
            duration: z.number(),
          }),
        ),
      }),
      "Каталог анимации",
    ),
  },
});

const projectMotion = z.object({
  revision: z.string(),
  preview: z.boolean().optional(),
  change: motionChange,
});

export function registerMotionRoutes(api: OpenAPIHono) {
  api.openapi(catalogRoute, (c) => c.json({ effects: motionCatalog }, 200));
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/motion",
    request: { params: z.object({ id: z.string() }), body: jsonBody(projectMotion) },
    responses: {
      200: jsonResponse(openProjectSchema, "Превью или сохранённая композиция"),
      400: problem("Недопустимые параметры анимации"),
      403: problem("Запрос не из локальной студии"),
      404: problem("Проект не найден"),
      409: problem("Конфликт редакций"),
      422: problem("Анимация недоступна"),
    },
  });
  api.post("/projects/:id/motion", async (c) => {
    if (!allowsLocalRequest(c.req.header("Origin")))
      return c.json({ message: "Откройте Bestgen." }, 403);
    const projectId = c.req.param("id");
    const project = findProject(projectId);
    if (!project) return c.json({ message: "Откройте проект заново." }, 404);
    const parsed = projectMotion.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ message: "Проверьте параметры анимации." }, 400);
    const { change, preview, revision } = parsed.data;
    try {
      const current = await openProject(project.folder);
      const snapshot = compositionSnapshot(projectId, revision);
      if (!snapshot || current.revision !== revision)
        return c.json({ message: "Композиция уже изменилась. Обновите превью." }, 409);
      const source = await readFile(join(snapshot, "index.html"), "utf8");
      const updated = applyCompositionMotion(source, change);
      if (preview) {
        const result = await publishComposition(projectId, snapshot, { draftHtml: updated });
        return c.json({ ...current, ...result });
      }
      const savingAt = performance.now();
      if (
        !(await withProjectFileMutation(project.folder, () =>
          writeProjectFile(project.folder, "index.html", updated, source),
        ))
      )
        return c.json({ message: "Файл композиции изменился во время сохранения." }, 409);
      return c.json(await openSavedProject(project.folder, "timeline", savingAt));
    } catch (error) {
      return c.json(
        { message: error instanceof Error ? error.message : "Не удалось применить анимацию." },
        422,
      );
    }
  });
}
