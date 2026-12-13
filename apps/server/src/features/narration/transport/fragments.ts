import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { binary, jsonBody, jsonResponse } from "../../../infrastructure/openapi";
import { assembleNarrationJob } from "../jobs/lifecycle";
import {
  chooseNarrationTake,
  listNarrationFragments,
  narrationTakeAudio,
} from "../takes/selection";
import { narrationJobInput, narrationJobOutput } from "../jobs/contract";
import { startNarrationTake } from "../takes/rerecord";
import { narrationId } from "../persistence/variant";
import {
  narrationFragmentId,
  narrationFragmentSelection,
  narrationFragmentsOutput,
  narrationTakeInput,
} from "../takes/catalogue";
import { audioResponse, params, problems, projectOperation } from "./request";

export function registerFragmentRoutes(api: OpenAPIHono) {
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
