import { syncMascotAudio } from "../narration/recording/publication";
import { withProjectFileMutation } from "../projects/file-transaction";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "@hono/zod-openapi";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  extractCompositionMetadata,
  editableScenes,
  maxTimelineSeconds,
  parseEditableTimeline,
  parseHtml,
  updateElementInHtml,
} from "@bestgen/hyperframes/editing";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { jsonBody, jsonResponse, problem } from "../../infrastructure/openapi";
import { openProjectSchema } from "../projects/project.contract";
import { writeProjectFile } from "../projects/project-files";
import { findProject, openProject, openSavedProject } from "../projects/project.service";
import { compositionSnapshot } from "./composition-revisions";
import { readCompositionMotion, reconcileSceneTransitions } from "./motion/source";
import { motionChange } from "./motion/types";

const timingEdit = z.object({
  id: z.string().min(1),
  startTime: z.number().min(0).max(maxTimelineSeconds).finite(),
  duration: z.number().positive().max(maxTimelineSeconds).finite(),
  content: z.string().max(8000).optional(),
  trackIndex: z.number().int().optional(),
  playbackStart: z.number().nonnegative().finite().optional(),
});
const visibilityEdit = z.object({ id: z.string().min(1), hidden: z.boolean() });
const revision = z.object({ revision: z.string() });
const editInput = z.union([
  revision.extend({ changes: z.array(z.union([timingEdit, visibilityEdit])).min(1) }),
  revision.extend(timingEdit.shape),
  revision.extend(visibilityEdit.shape),
]);
const editRequest = editInput.transform((value) => {
  if ("changes" in value) return value;
  const { revision, ...change } = value;
  return { revision, changes: [change] };
});

const element = z.looseObject({
  id: z.string(),
  type: z.string(),
  name: z.string(),
  startTime: z.number(),
  duration: z.number(),
  zIndex: z.number(),
  playbackStart: z.number().optional(),
  playbackRate: z.number().optional(),
  content: z.string().optional(),
  hidden: z.boolean().optional(),
});

export function registerTimelineRoutes(api: OpenAPIHono) {
  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/projects/{id}/timeline/{revision}",
    request: { params: revision.extend({ id: z.string() }) },
    responses: {
      200: jsonResponse(
        z.object({
          elements: z.array(element),
          duration: z.number(),
          motion: z.array(motionChange).optional(),
        }),
        "Таймлайн ревизии",
      ),
      404: problem("Ревизия не найдена"),
      422: problem("Таймлайн недоступен"),
    },
  });
  api.openAPIRegistry.registerPath({
    method: "put",
    path: "/projects/{id}/timeline",
    request: { params: z.object({ id: z.string() }), body: jsonBody(editInput) },
    responses: {
      200: jsonResponse(openProjectSchema, "Проект после монтажа"),
      400: problem("Недопустимая правка"),
      403: problem("Запрос не из локальной студии"),
      404: problem("Проект или клип не найден"),
      409: problem("Конфликт редакций"),
      422: problem("Правка не применена"),
    },
  });
  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/projects/{id}/scenes/{revision}",
    request: { params: revision.extend({ id: z.string() }) },
    responses: {
      200: jsonResponse(
        z.array(z.object({ id: z.string(), startTime: z.number(), duration: z.number() })),
        "Границы сцен ревизии",
      ),
      404: problem("Ревизия не найдена"),
      422: problem("Список сцен недоступен"),
    },
  });
  api.get("/projects/:id/scenes/:revision", async (c) => {
    const snapshot = compositionSnapshot(c.req.param("id"), c.req.param("revision"));
    if (!snapshot) return c.json({ message: "Обновите превью проекта." }, 404);
    try {
      const source = await readFile(join(snapshot, "index.html"), "utf8");
      return c.json(
        editableScenes(source).scenes.map(({ id, startTime, duration }) => ({
          id,
          startTime,
          duration,
        })),
      );
    } catch {
      return c.json({ message: "Не удалось прочитать список сцен." }, 422);
    }
  });
  api.get("/projects/:id/timeline/:revision", async (c) => {
    const snapshot = compositionSnapshot(c.req.param("id"), c.req.param("revision"));
    if (!snapshot) return c.json({ message: "Обновите превью проекта." }, 404);
    try {
      const source = await readFile(join(snapshot, "index.html"), "utf8");
      return c.json({
        elements: parseEditableTimeline(source).elements,
        duration: extractCompositionMetadata(source).compositionDuration ?? 0,
        motion: readCompositionMotion(source),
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
    const change = editRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!change.success) return c.json({ message: "Проверьте начало и длительность клипа." }, 400);
    try {
      const { revision, changes } = change.data;
      const current = await openProject(project.folder);
      if (current.revision !== revision)
        return c.json({ message: "Композиция уже изменилась. Обновите превью." }, 409);
      const source = await readFile(join(project.folder, "index.html"), "utf8");
      const editable = parseEditableTimeline(source).elements;
      const legacy = parseHtml(source).elements;
      const originals = new Map(editable.map((element) => [element.id, element]));
      const limit = extractCompositionMetadata(source).compositionDuration;
      const explicitMoves = new Set(
        changes.filter((edit) => "startTime" in edit).map((edit) => edit.id),
      );
      let updated = source;
      for (const edit of changes) {
        const { id } = edit;
        const original =
          originals.get(id) ?? editable[legacy.findIndex((element) => element.id === id)];
        if (!original) return c.json({ message: "Элемент недоступен для редактирования." }, 404);
        if ("hidden" in edit) {
          updated = updateElementInHtml(updated, original.id, { hidden: edit.hidden });
          continue;
        }
        const { startTime, duration, content, trackIndex, playbackStart } = edit;
        if (limit && startTime + duration > limit + 0.001)
          return c.json({ message: "Клип должен находиться внутри длительности композиции." }, 400);
        updated = updateElementInHtml(
          updated,
          original.id,
          {
            startTime,
            duration,
            trackIndex,
            ...((original.type === "audio" || original.type === "video") && { playbackStart }),
            ...(original.type === "text" && content !== undefined && { content }),
          },
          explicitMoves,
        );
      }
      if (changes.some((edit) => "hidden" in edit && !edit.hidden))
        updated = await syncMascotAudio(project.folder, updated);
      if (changes.some((edit) => "startTime" in edit)) {
        try {
          updated = reconcileSceneTransitions(source, updated);
          editableScenes(updated).validate(false);
        } catch (error) {
          return c.json(
            { message: error instanceof Error ? error.message : "Проверьте границы клипов." },
            400,
          );
        }
      }
      const savingAt = performance.now();
      if (
        !(await withProjectFileMutation(project.folder, () =>
          writeProjectFile(project.folder, "index.html", updated, source),
        ))
      )
        return c.json({ message: "Файл композиции изменился во время сохранения." }, 409);
      return c.json(await openSavedProject(project.folder, "timeline", savingAt));
    } catch {
      return c.json({ message: "Не удалось применить правку таймлайна." }, 422);
    }
  });
}
