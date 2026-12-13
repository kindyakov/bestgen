import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { binary, jsonBody, jsonResponse } from "../../../infrastructure/openapi";
import {
  applyNarrationJob,
  cancelNarrationJob,
  deleteNarrationJob,
  listNarrationJobs,
  narrationJobAudio,
  resumeNarrationJob,
  startNarrationJob,
} from "../jobs/lifecycle";
import {
  narrationJobDecision,
  narrationJobInput,
  narrationJobOutput,
  narrationJobsOutput,
  narrationPlanOutput,
} from "../jobs/contract";
import { planNarrationJob } from "../jobs/input";
import { narrationId } from "../persistence/variant";
import { audioResponse, params, problems, projectOperation } from "./request";

const collectionPath = "/projects/{id}/narration/jobs";
const jobPath = `${collectionPath}/{job}` as const;
const jobParams = params.extend({ job: narrationId });

export function registerNarrationJobRoutes(api: OpenAPIHono) {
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
      return projectOperation(c, id, async (folder) => {
        const { file, release } = await narrationJobAudio(folder, job, c.req.raw.signal);
        return audioResponse(file, c.req.header("Range"), release);
      });
    },
  );
}
