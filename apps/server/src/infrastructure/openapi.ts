import { z } from "@hono/zod-openapi";

const message = z.object({ message: z.string() });
export const binary = z.string().openapi({ format: "binary" });

export function jsonResponse<T extends z.ZodType>(schema: T, description: string) {
  return { description, content: { "application/json": { schema } } };
}

export function jsonBody<T extends z.ZodType>(schema: T) {
  return { required: true, content: { "application/json": { schema } } };
}

export const problem = (description: string) => jsonResponse(message, description);
