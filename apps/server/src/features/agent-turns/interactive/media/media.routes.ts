import { type OpenAPIHono, z } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { allowsLocalRequest } from "../../../../infrastructure/local-origin";
import { jsonBody, jsonResponse, problem } from "../../../../infrastructure/openapi";
import { findProject } from "../../../projects/project.service";
import { conversationDirectory } from "../../history/chat-storage";
import { listInteractiveMaterials, resolveInteractiveMaterial } from "./materials";
import { interactiveMediaResponse } from "./media-snapshots";

const path = "/projects/:id/chat/codex";
const payload = z.strictObject({
  libraryFolder: z.string().min(1).max(2048).optional(),
  asset: z.string().min(1).max(512).optional(),
});

export function registerInteractiveMediaRoutes(api: OpenAPIHono) {
  const project = z.object({ id: z.string() });
  const mediaResponse = {
    description: "Снимок изображения, изолированный HTML или образец голоса",
    content: { "application/octet-stream": { schema: z.string().openapi({ format: "binary" }) } },
  };
  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/projects/{id}/chat/codex/interactive-media/{mediaId}",
    request: { params: project.extend({ mediaId: z.string() }) },
    responses: { 200: mediaResponse, 404: problem("Снимок недоступен") },
  });
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/chat/codex/interactive-materials",
    request: { params: project, body: jsonBody(payload) },
    responses: {
      200: {
        description: "Список материалов или выбранное изображение",
        content: {
          ...jsonResponse(
            z.object({
              assets: z.array(
                z.object({
                  value: z.string(),
                  label: z.string(),
                  source: z.enum(["variant", "library"]),
                }),
              ),
              libraryUnavailable: z.boolean().optional(),
            }),
            "Материалы",
          ).content,
          ...mediaResponse.content,
        },
      },
      403: problem("Запрос не из локальной студии"),
      404: problem("Вариант недоступен"),
      422: problem("Материал недоступен"),
    },
  });
  api.get(`${path}/interactive-media/:mediaId`, async (c) => {
    const id = c.req.param("id");
    if (!findProject(id)) return c.notFound();
    return (
      (await interactiveMediaResponse(
        conversationDirectory(id, "codex"),
        c.req.param("mediaId"),
      )) ?? c.notFound()
    );
  });

  api.post(`${path}/interactive-materials`, bodyLimit({ maxSize: 4096 }), async (c) => {
    if (!allowsLocalRequest(c.req.header("Origin")))
      return c.json({ message: "Откройте чат в Bestgen." }, 403);
    const project = findProject(c.req.param("id"));
    if (!project) return c.notFound();
    try {
      const { libraryFolder, asset } = payload.parse(await c.req.json());
      if (!asset) return c.json(await listInteractiveMaterials(project.folder, libraryFolder));
      const material = await resolveInteractiveMaterial(project.folder, asset, libraryFolder);
      return new Response(new Uint8Array(material.bytes), {
        headers: {
          "Content-Type": material.mime,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Cross-Origin-Resource-Policy": "same-origin",
        },
      });
    } catch (problem) {
      return c.json(
        { message: problem instanceof Error ? problem.message : "Материал недоступен." },
        422,
      );
    }
  });
}
