import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";

import { registerProjectRoutes } from "./features/projects/project.routes";
import { registerExportRoutes } from "./features/exports/export.routes";
import { registerBriefRoutes } from "./features/video-brief/brief.routes";
import { registerCanvasRoutes } from "./features/compositions/canvas.routes";
import { registerTimelineRoutes } from "./features/compositions/timeline.routes";
import { registerMotionRoutes } from "./features/compositions/motion/routes";
import { registerNarrationRoutes } from "./features/narration/transport/routes";
import { registerLibraryRoutes } from "./features/library/library.routes";
import { registerChatRoutes } from "./features/agent-turns/chat.routes";
import { registerDesktopUpdateRoutes } from "./features/desktop/desktop-update.routes";
import { requestLogging } from "./infrastructure/request-logging";
import { registerInteractiveDevRoute } from "./features/agent-turns/interactive/dev-route";

export const api = new OpenAPIHono();
api.use("*", requestLogging);
api.onError((_error, context) => context.json({ message: "Внутренняя ошибка Bestgen." }, 500));
registerProjectRoutes(api);
registerExportRoutes(api);
registerBriefRoutes(api);
registerTimelineRoutes(api);
registerMotionRoutes(api);
registerCanvasRoutes(api);
registerNarrationRoutes(api);
registerLibraryRoutes(api);
registerChatRoutes(api);
registerDesktopUpdateRoutes(api);
if (process.env.BESTGEN_INTERACTIVE_DEV === "1" && process.env.NODE_ENV !== "production")
  registerInteractiveDevRoute(api);
const health = createRoute({
  method: "get",
  path: "/health",
  responses: {
    200: {
      description: "Локальный API Bestgen доступен",
      content: { "application/json": { schema: z.object({ status: z.literal("ok") }) } },
    },
  },
});

api.openapi(health, (c) => c.json({ status: "ok" } as const, 200));
api.doc31("/openapi.json", {
  openapi: "3.1.0",
  info: { title: "Bestgen API", version: "0.1.0" },
});
