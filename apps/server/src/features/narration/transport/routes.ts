import type { OpenAPIHono } from "@hono/zod-openapi";
import { registerDictionaryRoutes } from "./dictionary";
import { registerFragmentRoutes } from "./fragments";
import { registerNarrationJobRoutes } from "./jobs";
import { registerRecordingRoutes } from "./recording";
import { registerSettingsRoutes } from "./settings";
import { registerStorageRoutes } from "./storage";

export function registerNarrationRoutes(api: OpenAPIHono) {
  registerDictionaryRoutes(api);
  registerFragmentRoutes(api);
  registerNarrationJobRoutes(api);
  registerStorageRoutes(api);
  registerSettingsRoutes(api);
  registerRecordingRoutes(api);
}
