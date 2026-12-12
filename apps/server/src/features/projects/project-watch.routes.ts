import { watch } from "node:fs";
import type { EventEmitter } from "node:events";
import { z, type OpenAPIHono } from "@hono/zod-openapi";
import { streamSSE } from "hono/streaming";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { isProjectInput } from "./project-files";
import { findProject } from "./project.service";

export function registerProjectWatchRoutes(api: OpenAPIHono) {
  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/projects/{id}/watch",
    request: { params: z.object({ id: z.string() }) },
    responses: {
      200: {
        description: "Поток событий ready при подключении и changed при изменении файлов проекта",
        content: { "text/event-stream": { schema: z.string() } },
      },
      403: { description: "Запрос не из локальной студии" },
      404: { description: "Проект не найден" },
    },
  });
  api.get("/projects/:id/watch", (c) => {
    if (!allowsLocalRequest(c.req.header("Origin"))) return c.body(null, 403);
    const project = findProject(c.req.param("id"));
    if (!project) return c.notFound();
    const response = streamSSE(c, async (stream) => {
      let debounce: ReturnType<typeof setTimeout> | undefined;
      const watcher = watch(
        project.folder,
        { recursive: true, persistent: false },
        (_type, path) => {
          if (path && !path.split(/[\\/]/).every(isProjectInput)) return;
          clearTimeout(debounce);
          debounce = setTimeout(() => {
            void stream.writeSSE({ data: "changed" }).catch(() => undefined);
          }, 400);
        },
      );
      // SSE comments keep Bun and the studio proxy connected without triggering a refresh.
      const heartbeat = setInterval(() => {
        void stream.write(": keep-alive\n\n").catch(() => stream.abort());
      }, 5000);
      try {
        await new Promise<void>((resolve) => {
          stream.onAbort(resolve);
          (watcher as typeof watcher & EventEmitter).once("error", resolve);
          if (stream.aborted) resolve();
          else void stream.writeSSE({ data: "ready" }).catch(() => resolve());
        });
      } finally {
        clearTimeout(debounce);
        clearInterval(heartbeat);
        watcher.close();
      }
    });
    response.headers.set("Cache-Control", "no-cache, no-transform");
    response.headers.set("Content-Encoding", "identity");
    return response;
  });
}
