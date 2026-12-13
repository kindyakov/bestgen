import { type OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { jsonBody, jsonResponse, problem } from "../../../infrastructure/openapi";
import { findProject, tryLockProject } from "../../projects/project.service";
import {
  narrationSampleInput,
  narrationSampleOutput,
  playNarrationSample,
  savedNarrationSamples,
  savedSample,
} from "../providers/sample";
import { checkNarrationSettings } from "../providers/check";
import {
  narrationSettings,
  narrationSettingsInput,
  narrationSettingsOutput,
  narrationSettingsUpdate,
  refreshNarrationCatalog,
  speechProviderId,
  saveNarrationSettings,
  SpeechCredentialError,
} from "../providers/settings/studio";
import {
  saveVariantNarration,
  variantNarration,
  variantNarrationOutput,
  variantNarrationUpdate,
} from "../providers/settings/variant";
import { params, rejectRemoteNarrationRequest } from "./request";

const openSettings = "Откройте настройки озвучки в Bestgen.";

export function registerSettingsRoutes(api: OpenAPIHono) {
  const settingsPath = "/narration/settings";
  const settingsResponses = {
    200: jsonResponse(narrationSettingsOutput, "Настройки озвучки"),
    403: problem("Запрос не из локальной студии"),
    500: problem("Настройки озвучки недоступны"),
  };
  api.use(settingsPath, async (c, next) => {
    const rejected = rejectRemoteNarrationRequest(c, openSettings);
    if (rejected) return rejected;
    await next();
  });
  api.openapi(
    createRoute({
      method: "get",
      path: `${settingsPath}/samples`,
      responses: {
        200: jsonResponse(z.object({ samples: z.array(savedSample) }), "Сохранённые образцы"),
        403: problem("Запрос не из локальной студии"),
        422: problem("Не удалось прочитать образцы"),
      },
    }),
    async (c) => {
      const rejected = rejectRemoteNarrationRequest(c, openSettings);
      if (rejected) return rejected;
      try {
        return c.json({ samples: await savedNarrationSamples() }, 200);
      } catch {
        return c.json({ message: "Не удалось прочитать образцы." }, 422);
      }
    },
  );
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
      const rejected = rejectRemoteNarrationRequest(c, openSettings);
      if (rejected) return rejected;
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
      const rejected = rejectRemoteNarrationRequest(c, openSettings);
      if (rejected) return rejected;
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
      const rejected = rejectRemoteNarrationRequest(c, openSettings);
      if (rejected) return rejected;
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
      const rejected = rejectRemoteNarrationRequest(c, openSettings);
      if (rejected) return rejected;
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
      const rejected = rejectRemoteNarrationRequest(c, openSettings);
      if (rejected) return rejected;
      return c.json(
        await refreshNarrationCatalog(c.req.valid("json").provider, c.req.raw.signal),
        200,
      );
    },
  );
}
