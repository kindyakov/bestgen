import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "@hono/zod-openapi";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { findProject, openProject } from "../projects/project.service";
import { attachNarration, createNarration } from "./narration.service";

export function registerNarrationRoutes(api: OpenAPIHono) {
  api.post("/projects/:id/narration/:operation", async (c) => {
    if (!allowsLocalRequest(c.req.header("Origin")))
      return c.json({ message: "Откройте озвучку в Bestgen." }, 403);
    const project = findProject(c.req.param("id"));
    if (!project) return c.json({ message: "Откройте проект заново." }, 404);
    const target = z.coerce
      .number()
      .finite()
      .positive()
      .max(7200)
      .optional()
      .safeParse(c.req.query("duration"));
    if (!target.success)
      return c.json({ message: "Укажите положительный хронометраж в секундах." }, 400);
    try {
      if (c.req.param("operation") === "synthesize")
        await createNarration(project.folder, target.data);
      else if (c.req.param("operation") === "import") {
        const { file } = await c.req.parseBody();
        const extension =
          file instanceof File ? file.name.split(".").at(-1)?.toLowerCase() : undefined;
        if (!(file instanceof File) || (extension !== "mp3" && extension !== "wav"))
          return c.json({ message: "Выберите WAV или MP3." }, 400);
        if (file.size > 50 * 1024 * 1024)
          return c.json({ message: "Размер записи превышает 50 МБ." }, 413);
        await attachNarration(
          project.folder,
          new Uint8Array(await file.arrayBuffer()),
          extension,
          target.data,
        );
      } else return c.notFound();
      return c.json(await openProject(project.folder));
    } catch (error) {
      return c.json({ message: error instanceof Error ? error.message : "Сбой озвучки." }, 422);
    }
  });
}
