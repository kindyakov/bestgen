import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { jsonResponse } from "../../../infrastructure/openapi";
import { clearCompletedNarrationIntermediates } from "../persistence/history";
import { isNarrationSampleActive } from "../providers/sample";
import { narrationStorage, removeNarrationSamples } from "../persistence/usage";
import { localOperation, problems } from "./request";

const storageOutput = z
  .object({
    samplesBytes: z.number().int().nonnegative(),
    intermediateBytes: z.number().int().nonnegative(),
  })
  .openapi("NarrationStorage");
const storagePath = "/narration/settings/storage";

export function registerStorageRoutes(api: OpenAPIHono) {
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
