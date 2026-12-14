import type { OpenAPIHono } from "@hono/zod-openapi";
import { compileSurface } from "./publication/compile-surface";

export function registerInteractiveDevRoute(api: OpenAPIHono) {
  api.post("/dev/interactive/compile", async (c) => {
    try {
      const body: unknown = await c.req.json();
      if (
        !body ||
        typeof body !== "object" ||
        !("source" in body) ||
        typeof body.source !== "string" ||
        body.source.length > 65536
      )
        return c.json({ message: "Expected an A2UI description up to 64 KiB." }, 400);
      return c.json(compileSurface(body.source));
    } catch (problem) {
      return c.json(
        { message: problem instanceof Error ? problem.message : "Validation failed" },
        400,
      );
    }
  });
}
