import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { binary } from "../../infrastructure/openapi";
import { compositionSnapshot } from "../compositions/composition-revisions";
import { findProject } from "../projects/project.service";
import { describeExport, findExport, startExport } from "./export.service";

const state = z.object({
  id: z.string(),
  status: z.enum(["queued", "running", "ready", "failed"]),
  message: z.string().optional(),
  downloadUrl: z.string().optional(),
});
const stateResponse = {
  description: "Состояние экспорта",
  content: { "application/json": { schema: state } },
};
const errorResponse = {
  description: "Экспорт недоступен",
  content: { "application/json": { schema: z.object({ message: z.string() }) } },
};

const start = createRoute({
  method: "post",
  path: "/exports",
  request: {
    body: {
      required: true,
      content: {
        "application/json": { schema: z.object({ projectId: z.string(), revision: z.string() }) },
      },
    },
  },
  responses: { 202: stateResponse, 403: errorResponse, 404: errorResponse },
});

const status = createRoute({
  method: "get",
  path: "/exports/{id}",
  request: { params: z.object({ id: z.string() }) },
  responses: { 200: stateResponse, 404: errorResponse },
});

export function registerExportRoutes(api: OpenAPIHono) {
  api.openapi(start, (c) => {
    if (!allowsLocalRequest(c.req.header("Origin")))
      return c.json({ message: "Запустите экспорт из Bestgen." }, 403);
    const { projectId, revision } = c.req.valid("json");
    const project = findProject(projectId);
    const source = compositionSnapshot(projectId, revision);
    if (!project || !source)
      return c.json({ message: "Обновите превью и повторите экспорт." }, 404);
    return c.json(describeExport(startExport(projectId, revision, project.name, source)), 202);
  });
  api.openapi(status, (c) => {
    const job = findExport(c.req.valid("param").id);
    if (!job) return c.json({ message: "Экспорт не найден. Запустите его заново." }, 404);
    c.header("Cache-Control", "no-store");
    return c.json(describeExport(job), 200);
  });
  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/exports/{id}/download",
    request: { params: z.object({ id: z.string() }) },
    responses: {
      200: { description: "Готовый MP4", content: { "video/mp4": { schema: binary } } },
      404: { description: "Готовый экспорт отсутствует" },
    },
  });
  api.get("/exports/:id/download", (c) => {
    const job = findExport(c.req.param("id"));
    if (job?.status !== "ready") return c.notFound();
    return new Response(Bun.file(job.output), {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Disposition": `attachment; filename="bestgen.mp4"; filename*=UTF-8''${encodeURIComponent(job.filename).replace(/'/g, "%27")}`,
        "Cache-Control": "no-store",
      },
    });
  });
}
