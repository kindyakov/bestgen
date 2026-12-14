import { pendingTurnChange } from "../persistence/pending";
import { randomUUID } from "node:crypto";
import { publishTurnFiles } from "../../agent-turns/edits/turn-edit";
import { type OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { binary, jsonBody, jsonResponse, problem } from "../../../infrastructure/openapi";
import { openProjectSchema } from "../../projects/project.contract";
import { findProject, openProject, tryLockProject } from "../../projects/project.service";
import { attachNarration } from "../recording/import";
import { createNarration } from "../jobs/lifecycle";
import { pendingNarration, transcribeNarration } from "../recording/transcription";
import { retryNarrationTiming } from "../recording/job-timing";
import { params, rejectRemoteNarrationRequest } from "./request";

const duration = z.coerce.number().finite().positive().max(7200).optional();
const request = { params, query: z.object({ duration }) };
const responses = {
  200: jsonResponse(openProjectSchema, "Проект с озвучкой"),
  400: problem("Недопустимый хронометраж или аудиофайл"),
  403: problem("Запрос не из локальной студии"),
  404: problem("Проект не найден"),
  409: problem("Вариант занят"),
  422: problem("Не удалось завершить озвучку"),
};

export function registerRecordingRoutes(api: OpenAPIHono) {
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/narration/retry-timing",
    request: { params },
    responses,
  });
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/narration/synthesize",
    request,
    responses,
  });
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/narration/import",
    request: {
      ...request,
      body: {
        required: true,
        content: {
          "multipart/form-data": { schema: z.object({ file: binary }) },
        },
      },
    },
    responses: { ...responses, 413: problem("Запись превышает 50 МБ") },
  });
  const pendingPath = "/projects/{id}/narration/pending";
  const transcriptionPath = "/projects/{id}/narration/transcribe";
  const pendingResponse = z.object({
    pending: z
      .object({
        file: z.string(),
        duration: z.number(),
        message: z.string(),
        jobId: z.uuid().optional(),
        recognitionProviders: z.array(z.string()).optional(),
      })
      .nullable(),
    canTranscribe: z.boolean(),
    hasTranscript: z.boolean(),
    recognitionProviders: z.array(z.string()).optional(),
    source: z.string().optional(),
  });
  const transcriptionResponse = z.object({
    text: z.string(),
    words: z.array(z.object({ word: z.string(), start: z.number(), end: z.number() })).optional(),
    discrepancies: z
      .array(
        z.object({
          kind: z.enum(["missing", "repeated", "number"]),
          start: z.number(),
          expected: z.string().optional(),
          actual: z.string().optional(),
          fragmentId: z.string().optional(),
        }),
      )
      .optional(),
  });
  const readResponses = {
    403: responses[403],
    404: responses[404],
    422: responses[422],
  };
  api.openapi(
    createRoute({
      method: "get",
      path: pendingPath,
      request: { params },
      responses: { 200: jsonResponse(pendingResponse, "Сохранённая запись"), ...readResponses },
    }),
    async (c) => {
      const rejected = rejectRemoteNarrationRequest(c);
      if (rejected) return rejected;
      const project = findProject(c.req.valid("param").id);
      if (!project) return c.json({ message: "Откройте проект заново." }, 404);
      try {
        return c.json(await pendingNarration(project.folder), 200);
      } catch {
        return c.json({ message: "Не удалось прочитать состояние озвучки." }, 422);
      }
    },
  );
  api.openapi(
    createRoute({
      method: "post",
      path: transcriptionPath,
      request: {
        params,
        body: jsonBody(
          z.object({
            mode: z.enum(["text", "words"]),
            allowRecognition: z.boolean().optional(),
          }),
        ),
      },
      responses: {
        200: jsonResponse(transcriptionResponse, "Распознанная речь"),
        ...readResponses,
      },
    }),
    async (c) => {
      const rejected = rejectRemoteNarrationRequest(c);
      if (rejected) return rejected;
      const project = findProject(c.req.valid("param").id);
      if (!project) return c.json({ message: "Откройте проект заново." }, 404);
      try {
        const { mode, allowRecognition } = c.req.valid("json");
        return c.json(
          await transcribeNarration(
            project.folder,
            mode,
            Boolean(allowRecognition),
            c.req.raw.signal,
          ),
          200,
        );
      } catch (error) {
        return c.json(
          { message: error instanceof Error ? error.message : "Не удалось распознать речь." },
          422,
        );
      }
    },
  );
  api.post("/projects/:id/narration/:operation", async (c) => {
    const rejected = rejectRemoteNarrationRequest(c, undefined, false);
    if (rejected) return rejected;
    const id = c.req.param("id");
    const project = findProject(id);
    if (!project) return c.json({ message: "Откройте проект заново." }, 404);
    const target = duration.safeParse(c.req.query("duration"));
    if (!target.success)
      return c.json({ message: "Укажите положительный хронометраж в секундах." }, 400);
    const unlock = tryLockProject(id);
    if (!unlock)
      return c.json({ message: "Дождитесь завершения активной правки или озвучки." }, 409);
    try {
      if (c.req.param("operation") === "synthesize")
        await createNarration(project.folder, target.data, c.req.raw.signal);
      else if (c.req.param("operation") === "retry-timing")
        await retryNarrationTiming(project.folder, c.req.raw.signal, async (draft, entries) => {
          const pending = await pendingTurnChange(project.folder, draft.turn);
          if (!pending) throw new Error("Ожидающая синхронизации правка изменилась.");
          await publishTurnFiles(project.folder, entries, {
            composition: { projectId: id },
            finalization: [pending],
            turn: draft.turn ?? { engine: "codex", id: randomUUID() },
            preconditions: draft.preconditions,
            signal: c.req.raw.signal,
          });
        });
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
    } finally {
      unlock();
    }
  });
}
