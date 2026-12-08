import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { findProject } from "../projects/project.service";
import { readBriefField, saveBriefField } from "./brief.service";

const params = z.object({ id: z.string(), field: z.enum(["scenario", "design", "narration"]) });
const document = z.object({ text: z.string(), version: z.string() });
const body = document.extend({ text: z.string().max(512_000) });
const result = {
  description: "Документ проекта",
  content: { "application/json": { schema: document } },
};
const error = {
  description: "Не удалось прочитать или сохранить документ",
  content: { "application/json": { schema: z.object({ message: z.string() }) } },
};

const read = createRoute({
  method: "get",
  path: "/projects/{id}/brief/{field}",
  request: { params },
  responses: { 200: result, 404: error, 422: error },
});
const save = createRoute({
  method: "put",
  path: "/projects/{id}/brief/{field}",
  request: { params, body: { required: true, content: { "application/json": { schema: body } } } },
  responses: { 200: result, 403: error, 404: error, 409: error, 422: error },
});

export function registerBriefRoutes(api: OpenAPIHono) {
  api.openapi(read, async (c) => {
    const { id, field } = c.req.valid("param");
    const project = findProject(id);
    if (!project) return c.json({ message: "Откройте проект заново." }, 404);
    c.header("Cache-Control", "no-store");
    try {
      return c.json(await readBriefField(project.folder, field), 200);
    } catch {
      return c.json({ message: "Не удалось прочитать документ проекта." }, 422);
    }
  });
  api.openapi(save, async (c) => {
    if (!allowsLocalRequest(c.req.header("Origin")))
      return c.json({ message: "Откройте документ в Bestgen." }, 403);
    const { id, field } = c.req.valid("param");
    const { text, version } = c.req.valid("json");
    const project = findProject(id);
    if (!project) return c.json({ message: "Откройте проект заново." }, 404);
    try {
      const saved = await saveBriefField(project.folder, field, version, text);
      if (!saved)
        return c.json({ message: "Документ уже изменён. Обновите его перед сохранением." }, 409);
      return c.json(saved, 200);
    } catch {
      return c.json({ message: "Не удалось сохранить документ проекта." }, 422);
    }
  });
}
