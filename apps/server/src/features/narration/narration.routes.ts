import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute, z } from "@hono/zod-openapi";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { binary, jsonBody, jsonResponse, problem } from "../../infrastructure/openapi";
import { openProjectSchema } from "../projects/project.contract";
import { findProject, openProject } from "../projects/project.service";
import { attachNarration, checkNarrationSettings, createNarration } from "./narration.service";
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

const duration = z.coerce.number().finite().positive().max(7200).optional();
const request = { params: z.object({ id: z.string() }), query: z.object({ duration }) };
const responses = {
  200: jsonResponse(openProjectSchema, "Проект с озвучкой"),
  400: problem("Недопустимый хронометраж или аудиофайл"),
  403: problem("Запрос не из локальной студии"),
  404: problem("Проект не найден"),
  422: problem("Озвучка не подключена"),
};

export function registerNarrationRoutes(api: OpenAPIHono) {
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
  api.post("/projects/:id/narration/:operation", async (c) => {
    if (!allowsLocalRequest(c.req.header("Origin")))
      return c.json({ message: "Откройте озвучку в Bestgen." }, 403);
    const project = findProject(c.req.param("id"));
    if (!project) return c.json({ message: "Откройте проект заново." }, 404);
    const target = duration.safeParse(c.req.query("duration"));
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
