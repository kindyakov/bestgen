import { errorKind, logger, withRequestId } from "@bestgen/logging";
import type { MiddlewareHandler } from "hono";
import { routePath } from "hono/route";

const log = logger("http");

export const requestLogging: MiddlewareHandler = (context, next) => {
  const requestId = crypto.randomUUID();
  const started = performance.now();
  context.header("X-Request-Id", requestId);

  return withRequestId(requestId, async () => {
    await next();
    const route = routePath(context, -1) || "*";
    const method = context.req.method;
    const status = context.res.status;
    const missingStatus =
      method === "GET" &&
      status === 404 &&
      (route === "/projects/:id/chat/:engine" || route === "/exports/:id");
    const fields = {
      method,
      route,
      status,
      durationMs: Math.round(performance.now() - started),
      ...(context.error && { errorType: errorKind(context.error) }),
    };

    if (status >= 500) log.error(fields, "http.completed");
    else if (status >= 400 && !missingStatus) log.warn(fields, "http.completed");
    else if (method === "GET") log.debug(fields, "http.completed");
    else log.info(fields, "http.completed");
  });
};
