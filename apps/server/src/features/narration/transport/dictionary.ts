import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { jsonBody, jsonResponse } from "../../../infrastructure/openapi";
import { withProjectFileMutation } from "../../projects/file-transaction";
import {
  pronunciationDictionary,
  readPronunciationDictionary,
  writePronunciationDictionary,
} from "../persistence/pronunciation";
import { settingsDirectory } from "../providers/settings/studio";
import { localOperation, params, problems, projectOperation } from "./request";

const dictionary = z.object({ entries: pronunciationDictionary }).openapi("NarrationDictionary");
const dictionaryResponses = {
  200: jsonResponse(dictionary, "Словарь произношения"),
  ...problems,
};

export function registerDictionaryRoutes(api: OpenAPIHono) {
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
          {
            entries: await withProjectFileMutation(folder, () =>
              writePronunciationDictionary(folder, c.req.valid("json").entries),
            ),
          },
          200,
        ),
      ),
  );
}
