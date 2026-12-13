import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute, z } from "@hono/zod-openapi";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { binary, jsonBody, jsonResponse, problem } from "../../infrastructure/openapi";
import { openProjectSchema } from "../projects/project.contract";
import { findProject, openProject, tryLockProject } from "../projects/project.service";
import { registerNarrationJobRoutes } from "./narration-job.routes";
import {
  narrationSampleInput,
  narrationSampleOutput,
  playNarrationSample,
} from "./narration-sample";
import {
  attachNarration,
  checkNarrationSettings,
  createNarration,
  pendingNarration,
  retryNarrationTiming,
  transcribeNarration,
} from "./narration.service";
import {
  narrationSettings,
  narrationSettingsInput,
  narrationSettingsOutput,
  narrationSettingsUpdate,
  refreshNarrationCatalog,
  speechProviderId,
  saveNarrationSettings,
  SpeechCredentialError,
} from "./speech-provider";
import {
  saveVariantNarration,
  variantNarration,
  variantNarrationOutput,
  variantNarrationUpdate,
} from "./variant-narration";

const duration = z.coerce.number().finite().positive().max(7200).optional();
const params = z.object({ id: z.string() });
const request = { params, query: z.object({ duration }) };
const responses = {
  200: jsonResponse(openProjectSchema, "Проект с озвучкой"),
  400: problem("Недопустимый хронометраж или аудиофайл"),
  403: problem("Запрос не из локальной студии"),
  404: problem("Проект не найден"),
  409: problem("Вариант занят"),
  422: problem("Не удалось завершить озвучку"),
};

export function registerNarrationRoutes(api: OpenAPIHono) {
  registerNarrationJobRoutes(api);
  const settingsPath = "/narration/settings";
  const settingsResponses = {
    200: jsonResponse(narrationSettingsOutput, "Настройки озвучки"),
    403: problem("Запрос не из локальной студии"),
    500: problem("Настройки озвучки недоступны"),
  };
  api.use(settingsPath, async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (!allowsLocalRequest(c.req.header("Origin")))
      return c.json({ message: "Откройте настройки озвучки в Bestgen." }, 403);
    await next();
  });
  api.openapi(
    createRoute({ method: "get", path: settingsPath, responses: settingsResponses }),
    async (c) => c.json(await narrationSettings(), 200),
  );
  const variantSettingsPath = "/projects/{id}/narration/settings";
  const variantResponses = {
    200: jsonResponse(variantNarrationOutput, "Озвучка варианта"),
    403: problem("Запрос не из локальной студии"),
    404: problem("Вариант не найден"),
    422: problem("Настройки озвучки варианта недоступны"),
  };
  api.openapi(
    createRoute({
      method: "get",
      path: variantSettingsPath,
      request: { params },
      responses: variantResponses,
    }),
    async (c) => {
      c.header("Cache-Control", "no-store");
      if (!allowsLocalRequest(c.req.header("Origin")))
        return c.json({ message: "Откройте настройки озвучки в Bestgen." }, 403);
      const project = findProject(c.req.valid("param").id);
      if (!project) return c.json({ message: "Откройте вариант заново." }, 404);
      try {
        return c.json(await variantNarration(project.folder), 200);
      } catch {
        return c.json({ message: "Не удалось прочитать настройки озвучки варианта." }, 422);
      }
    },
  );
  api.openapi(
    createRoute({
      method: "put",
      path: variantSettingsPath,
      request: { params, body: jsonBody(variantNarrationUpdate) },
      responses: {
        ...variantResponses,
        400: problem("Недопустимые настройки озвучки"),
        409: problem("Вариант занят"),
      },
    }),
    async (c) => {
      c.header("Cache-Control", "no-store");
      if (!allowsLocalRequest(c.req.header("Origin")))
        return c.json({ message: "Откройте настройки озвучки в Bestgen." }, 403);
      const { id } = c.req.valid("param");
      const project = findProject(id);
      if (!project) return c.json({ message: "Откройте вариант заново." }, 404);
      const unlock = tryLockProject(id);
      if (!unlock)
        return c.json({ message: "Дождитесь завершения активной правки или озвучки." }, 409);
      try {
        return c.json(await saveVariantNarration(project.folder, c.req.valid("json")), 200);
      } catch {
        return c.json({ message: "Не удалось сохранить настройки озвучки варианта." }, 422);
      } finally {
        unlock();
      }
    },
    (result, c) => {
      if (!result.success) return c.json({ message: "Проверьте настройки озвучки." }, 400);
    },
  );
  api.openapi(
    createRoute({
      method: "put",
      path: settingsPath,
      request: { body: jsonBody(narrationSettingsUpdate) },
      responses: {
        ...settingsResponses,
        400: problem("Недопустимые настройки озвучки"),
        422: problem("Не удалось обновить ключ озвучки"),
      },
    }),
    async (c) => {
      try {
        return c.json(await saveNarrationSettings(c.req.valid("json")), 200);
      } catch (error) {
        if (!(error instanceof SpeechCredentialError)) throw error;
        return c.json({ message: error.message }, 422);
      }
    },
    (result, c) => {
      if (!result.success) return c.json({ message: "Проверьте настройки озвучки." }, 400);
    },
  );
  api.openapi(
    createRoute({
      method: "post",
      path: `${settingsPath}/check`,
      request: {
        body: jsonBody(narrationSettingsInput.extend({ includeAudio: z.boolean().optional() })),
      },
      responses: {
        200: jsonResponse(
          z.object({
            model: z.string(),
            voice: z.string(),
            verification: z.enum(["connection", "synthesis"]).optional(),
            audioBase64: z.string().optional(),
            audioMime: z.enum(["audio/mpeg", "audio/wav"]).optional(),
          }),
          "Результат проверки с аудио при запросе предпрослушивания",
        ),
        400: problem("Недопустимые настройки озвучки"),
        403: problem("Запрос не из локальной студии"),
        422: problem("Проверка озвучки не прошла"),
      },
    }),
    async (c) => {
      c.header("Cache-Control", "no-store");
      if (!allowsLocalRequest(c.req.header("Origin")))
        return c.json({ message: "Откройте настройки озвучки в Bestgen." }, 403);
      try {
        return c.json(await checkNarrationSettings(c.req.valid("json"), c.req.raw.signal), 200);
      } catch (error) {
        return c.json({ message: error instanceof Error ? error.message : "Сбой озвучки." }, 422);
      }
    },
    (result, c) => {
      if (!result.success) return c.json({ message: "Проверьте настройки озвучки." }, 400);
    },
  );
  api.openapi(
    createRoute({
      method: "post",
      path: `${settingsPath}/sample`,
      request: { body: jsonBody(narrationSampleInput) },
      responses: {
        200: jsonResponse(narrationSampleOutput, "Образец голоса или запрос согласия на синтез"),
        400: problem("Недопустимые параметры образца"),
        403: problem("Запрос не из локальной студии"),
        422: problem("Не удалось воспроизвести образец"),
      },
    }),
    async (c) => {
      c.header("Cache-Control", "no-store");
      if (!allowsLocalRequest(c.req.header("Origin")))
        return c.json({ message: "Откройте настройки озвучки в Bestgen." }, 403);
      try {
        return c.json(await playNarrationSample(c.req.valid("json"), c.req.raw.signal), 200);
      } catch (error) {
        return c.json(
          {
            message: error instanceof Error ? error.message : "Не удалось воспроизвести образец.",
          },
          422,
        );
      }
    },
    (result, c) => {
      if (!result.success) return c.json({ message: "Проверьте параметры образца голоса." }, 400);
    },
  );
  api.openapi(
    createRoute({
      method: "post",
      path: `${settingsPath}/catalog`,
      request: { body: jsonBody(z.object({ provider: speechProviderId })) },
      responses: { ...settingsResponses, 400: problem("Недопустимый провайдер озвучки") },
    }),
    async (c) => {
      c.header("Cache-Control", "no-store");
      if (!allowsLocalRequest(c.req.header("Origin")))
        return c.json({ message: "Откройте настройки озвучки в Bestgen." }, 403);
      return c.json(
        await refreshNarrationCatalog(c.req.valid("json").provider, c.req.raw.signal),
        200,
      );
    },
  );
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
      })
      .nullable(),
    canTranscribe: z.boolean(),
    hasTranscript: z.boolean(),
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
      c.header("Cache-Control", "no-store");
      if (!allowsLocalRequest(c.req.header("Origin")))
        return c.json({ message: "Откройте озвучку в Bestgen." }, 403);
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
      c.header("Cache-Control", "no-store");
      if (!allowsLocalRequest(c.req.header("Origin")))
        return c.json({ message: "Откройте озвучку в Bestgen." }, 403);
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
    if (!allowsLocalRequest(c.req.header("Origin")))
      return c.json({ message: "Откройте озвучку в Bestgen." }, 403);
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
        await retryNarrationTiming(project.folder, c.req.raw.signal);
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
