import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { binary, jsonBody, jsonResponse, problem } from "../../infrastructure/openapi";
import { findProject } from "../projects/project.service";
import {
  applyNarrationJob,
  assembleNarrationJob,
  cancelNarrationJob,
  chooseNarrationTake,
  clearCompletedNarrationIntermediates,
  deleteNarrationJob,
  listNarrationFragments,
  listNarrationJobs,
  narrationJobAudio,
  narrationJobDecision,
  narrationJobInput,
  narrationJobOutput,
  narrationJobsOutput,
  narrationPlanOutput,
  narrationTakeAudio,
  planNarrationJob,
  resumeNarrationJob,
  startNarrationJob,
  startNarrationTake,
} from "./narration-jobs";
import { isNarrationSampleActive } from "./narration-sample";
import {
  narrationId,
  narrationStorage,
  pronunciationDictionary,
  readPronunciationDictionary,
  removeNarrationSamples,
  writePronunciationDictionary,
} from "./narration-storage";
import {
  narrationFragmentId,
  narrationFragmentSelection,
  narrationFragmentsOutput,
  narrationTakeInput,
} from "./narration-takes";
import { settingsDirectory } from "./speech-provider";

const storageOutput = z
  .object({
    samplesBytes: z.number().int().nonnegative(),
    intermediateBytes: z.number().int().nonnegative(),
  })
  .openapi("NarrationStorage");
const collectionPath = "/projects/{id}/narration/jobs";
const jobPath = `${collectionPath}/{job}` as const;
const storagePath = "/narration/settings/storage";
const params = z.object({ id: z.string() });
const jobParams = params.extend({ job: narrationId });
const problems = {
  403: problem("Запрос не из локальной студии"),
  404: problem("Вариант не найден"),
  422: problem("Операция озвучки недоступна"),
};

async function localOperation<T>(c: Context, operation: () => Promise<T>) {
  c.header("Cache-Control", "no-store");
  if (!allowsLocalRequest(c.req.header("Origin")))
    return c.json({ message: "Откройте озвучку в Bestgen." }, 403);
  try {
    return await operation();
  } catch (error) {
    return c.json(
      { message: error instanceof Error ? error.message : "Операция озвучки недоступна." },
      422,
    );
  }
}

function projectOperation<T>(c: Context, id: string, operation: (folder: string) => Promise<T>) {
  return localOperation(c, async () => {
    const project = findProject(id);
    if (!project) return c.json({ message: "Откройте вариант заново." }, 404);
    return operation(project.folder);
  });
}

function audioResponse(file: Bun.BunFile, header?: string) {
  const headers = { "Accept-Ranges": "bytes", "Content-Type": file.type || "audio/wav" };
  if (!header)
    return new Response(file, { headers: { ...headers, "Content-Length": String(file.size) } });
  const range = /^bytes=(\d*)-(\d*)$/.exec(header);
  const from = range?.[1];
  const to = range?.[2];
  const start = from ? Number(from) : to ? Math.max(0, file.size - Number(to)) : file.size;
  const end = from && to ? Math.min(file.size - 1, Number(to)) : file.size - 1;
  if (
    start >= file.size ||
    end < start ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end)
  )
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${file.size}` },
    });
  return new Response(file.slice(start, end + 1), {
    status: 206,
    headers: {
      ...headers,
      "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${file.size}`,
    },
  });
}

function registerFragmentRoutes(api: OpenAPIHono) {
  const collection = "/projects/{id}/narration/fragments";
  const fragment = `${collection}/{fragment}` as const;
  const fragmentParams = params.extend({ fragment: narrationFragmentId });
  const fragmentResponses = {
    200: jsonResponse(narrationFragmentsOutput, "Фрагменты и сохранённые дубли"),
    ...problems,
  };
  const operationResponses = {
    200: jsonResponse(narrationJobOutput, "Текущая операция озвучки"),
    ...problems,
  };
  api.openapi(
    createRoute({
      method: "get",
      path: collection,
      request: { params },
      responses: fragmentResponses,
    }),
    (c) =>
      projectOperation(c, c.req.valid("param").id, async (folder) =>
        c.json(await listNarrationFragments(folder), 200),
      ),
  );
  api.openapi(
    createRoute({
      method: "post",
      path: `${collection}/assemble`,
      request: { params, body: jsonBody(narrationJobInput) },
      responses: operationResponses,
    }),
    (c) =>
      projectOperation(c, c.req.valid("param").id, async (folder) =>
        c.json(await assembleNarrationJob(folder, c.req.valid("json")), 200),
      ),
  );
  api.openapi(
    createRoute({
      method: "post",
      path: `${fragment}/takes`,
      request: { params: fragmentParams, body: jsonBody(narrationTakeInput) },
      responses: operationResponses,
    }),
    (c) => {
      const { id, fragment } = c.req.valid("param");
      return projectOperation(c, id, async (folder) =>
        c.json(await startNarrationTake(folder, fragment, c.req.valid("json")), 200),
      );
    },
  );
  api.openapi(
    createRoute({
      method: "put",
      path: `${fragment}/selection`,
      request: { params: fragmentParams, body: jsonBody(narrationFragmentSelection) },
      responses: fragmentResponses,
    }),
    (c) => {
      const { id, fragment } = c.req.valid("param");
      return projectOperation(c, id, async (folder) =>
        c.json(await chooseNarrationTake(folder, fragment, c.req.valid("json").take), 200),
      );
    },
  );
  const audio = {
    description: "Дубль фрагмента",
    content: { "audio/wav": { schema: binary }, "audio/mpeg": { schema: binary } },
  };
  api.openapi(
    createRoute({
      method: "get",
      path: `${fragment}/takes/{take}/audio`,
      request: { params: fragmentParams.extend({ take: narrationId }) },
      responses: {
        200: audio,
        206: audio,
        416: { description: "Диапазон вне записи" },
        ...problems,
      },
    }),
    (c) => {
      const { id, fragment, take } = c.req.valid("param");
      return projectOperation(c, id, async (folder) =>
        audioResponse(await narrationTakeAudio(folder, fragment, take), c.req.header("Range")),
      );
    },
  );
}

const dictionary = z.object({ entries: pronunciationDictionary }).openapi("NarrationDictionary");
const dictionaryResponses = {
  200: jsonResponse(dictionary, "Словарь произношения"),
  ...problems,
};

function registerDictionaryRoutes(api: OpenAPIHono) {
  const studio = "/narration/settings/pronunciation";
  const variant = "/projects/{id}/narration/settings/pronunciation";
  api.openapi(createRoute({ method: "get", path: studio, responses: dictionaryResponses }), (c) =>
    localOperation(c, async () =>
      c.json({ entries: await readPronunciationDictionary(settingsDirectory()) }, 200),
    ),
  );
  api.openapi(
    createRoute({
      method: "put",
      path: studio,
      request: { body: jsonBody(dictionary) },
      responses: dictionaryResponses,
    }),
    (c) =>
      localOperation(c, async () =>
        c.json(
          {
            entries: await writePronunciationDictionary(
              settingsDirectory(),
              c.req.valid("json").entries,
            ),
          },
          200,
        ),
      ),
  );
  api.openapi(
    createRoute({
      method: "get",
      path: variant,
      request: { params },
      responses: dictionaryResponses,
    }),
    (c) =>
      projectOperation(c, c.req.valid("param").id, async (folder) =>
        c.json({ entries: await readPronunciationDictionary(folder) }, 200),
      ),
  );
  api.openapi(
    createRoute({
      method: "put",
      path: variant,
      request: { params, body: jsonBody(dictionary) },
      responses: dictionaryResponses,
    }),
    (c) =>
      projectOperation(c, c.req.valid("param").id, async (folder) =>
        c.json(
          { entries: await writePronunciationDictionary(folder, c.req.valid("json").entries) },
          200,
        ),
      ),
  );
}

export function registerNarrationJobRoutes(api: OpenAPIHono) {
  registerDictionaryRoutes(api);
  registerFragmentRoutes(api);
  api.openapi(
    createRoute({
      method: "post",
      path: `${collectionPath}/plan`,
      request: { params, body: jsonBody(narrationJobInput) },
      responses: { 200: jsonResponse(narrationPlanOutput, "Оценка озвучки"), ...problems },
    }),
    (c) =>
      projectOperation(c, c.req.valid("param").id, async (folder) =>
        c.json(await planNarrationJob(folder, c.req.valid("json")), 200),
      ),
  );

  api.openapi(
    createRoute({
      method: "get",
      path: collectionPath,
      request: { params },
      responses: { 200: jsonResponse(narrationJobsOutput, "Записи озвучки варианта"), ...problems },
    }),
    (c) =>
      projectOperation(c, c.req.valid("param").id, async (folder) =>
        c.json(await listNarrationJobs(folder), 200),
      ),
  );

  api.openapi(
    createRoute({
      method: "post",
      path: collectionPath,
      request: { params, body: jsonBody(narrationJobInput) },
      responses: { 200: jsonResponse(narrationJobOutput, "Текущая сборка"), ...problems },
    }),
    (c) =>
      projectOperation(c, c.req.valid("param").id, async (folder) =>
        c.json(await startNarrationJob(folder, c.req.valid("json")), 200),
      ),
  );

  api.openapi(
    createRoute({
      method: "post",
      path: `${jobPath}/{action}`,
      request: {
        params: jobParams.extend({ action: z.enum(["cancel", "resume", "apply"]) }),
        body: jsonBody(narrationJobDecision),
      },
      responses: { 200: jsonResponse(narrationJobOutput, "Состояние записи"), ...problems },
    }),
    (c) => {
      const { id, job, action } = c.req.valid("param");
      const decision = c.req.valid("json");
      return projectOperation(c, id, async (folder) => {
        if (action === "cancel") return c.json(await cancelNarrationJob(folder, job), 200);
        if (action === "apply") return c.json(await applyNarrationJob(folder, job), 200);
        return c.json(await resumeNarrationJob(folder, job, decision), 200);
      });
    },
  );

  api.openapi(
    createRoute({
      method: "delete",
      path: jobPath,
      request: { params: jobParams },
      responses: {
        200: jsonResponse(z.object({ deleted: z.literal(true) }), "Запись удалена"),
        ...problems,
      },
    }),
    (c) => {
      const { id, job } = c.req.valid("param");
      return projectOperation(c, id, async (folder) =>
        c.json(await deleteNarrationJob(folder, job), 200),
      );
    },
  );

  const audio = { description: "Запись озвучки", content: { "audio/wav": { schema: binary } } };
  api.openapi(
    createRoute({
      method: "get",
      path: `${jobPath}/audio`,
      request: { params: jobParams },
      responses: {
        200: audio,
        206: audio,
        416: { description: "Диапазон вне записи" },
        ...problems,
      },
    }),
    (c) => {
      const { id, job } = c.req.valid("param");
      return projectOperation(c, id, async (folder) =>
        audioResponse(
          await narrationJobAudio(folder, job, c.req.raw.signal),
          c.req.header("Range"),
        ),
      );
    },
  );

  const storageResponses = {
    200: jsonResponse(storageOutput, "Размеры хранилища озвучки"),
    ...problems,
  };
  api.openapi(
    createRoute({
      method: "get",
      path: storagePath,
      responses: storageResponses,
    }),
    (c) => localOperation(c, async () => c.json(await narrationStorage(), 200)),
  );
  api.openapi(
    createRoute({
      method: "delete",
      path: storagePath,
      responses: storageResponses,
    }),
    (c) =>
      localOperation(c, async () => {
        await Promise.all([
          removeNarrationSamples(isNarrationSampleActive),
          clearCompletedNarrationIntermediates(),
        ]);
        return c.json(await narrationStorage(), 200);
      }),
  );
}
