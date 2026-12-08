import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "@hono/zod-openapi";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  extractCompositionMetadata,
  parseHtml,
  updateElementInHtml,
} from "@bestgen/hyperframes/editing";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { writeProjectFile } from "../projects/project-files";
import { findProject, openProject } from "../projects/project.service";
import { compositionSnapshot } from "./composition-revisions";

const edit = z.object({
  id: z.string().min(1),
  revision: z.string(),
  startTime: z.number().min(0).finite(),
  duration: z.number().positive().finite(),
  content: z.string().max(8000).optional(),
});

export function registerTimelineRoutes(api: OpenAPIHono) {
  api.get("/projects/:id/timeline/:revision", async (c) => {
    const snapshot = compositionSnapshot(c.req.param("id"), c.req.param("revision"));
    if (!snapshot) return c.json({ message: "Обновите превью проекта." }, 404);
    try {
      const source = await readFile(join(snapshot, "index.html"), "utf8");
      return c.json({
        elements: parseHtml(source).elements,
        duration: extractCompositionMetadata(source).compositionDuration ?? 0,
      });
    } catch {
      return c.json({ message: "Не удалось прочитать таймлайн композиции." }, 422);
    }
  });

  api.put("/projects/:id/timeline", async (c) => {
    if (!allowsLocalRequest(c.req.header("Origin")))
      return c.json({ message: "Откройте монтаж в Bestgen." }, 403);
    const project = findProject(c.req.param("id"));
    if (!project) return c.json({ message: "Откройте проект заново." }, 404);
    const change = edit.safeParse(await c.req.json().catch(() => undefined));
    if (!change.success) return c.json({ message: "Проверьте начало и длительность клипа." }, 400);
    try {
      const { id, revision, startTime, duration, content } = change.data;
      const current = await openProject(project.folder);
      if (current.revision !== revision)
        return c.json({ message: "Композиция уже изменилась. Обновите превью." }, 409);
      const source = await readFile(join(project.folder, "index.html"), "utf8");
      const original = parseHtml(source).elements.find((item) => item.id === id);
      if (!original) return c.json({ message: "Элемент недоступен для редактирования." }, 404);
      const limit = extractCompositionMetadata(source).compositionDuration;
      if (limit && startTime + duration > limit + 0.001)
        return c.json({ message: "Клип должен находиться внутри длительности композиции." }, 400);
      const updated = updateElementInHtml(source, id, {
        startTime,
        duration,
        ...(original.type === "text" && content !== undefined && { content }),
      });
      if (!(await writeProjectFile(project.folder, "index.html", updated, source)))
        return c.json({ message: "Файл композиции изменился во время сохранения." }, 409);
      return c.json(await openProject(project.folder));
    } catch {
      return c.json({ message: "Не удалось применить правку таймлайна." }, 422);
    }
  });
}
