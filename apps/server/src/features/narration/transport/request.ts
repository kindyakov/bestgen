import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { allowsLocalRequest } from "../../../infrastructure/local-origin";
import { problem } from "../../../infrastructure/openapi";
import { findProject } from "../../projects/project.service";

export const params = z.object({ id: z.string() });
export const problems = {
  403: problem("Запрос не из локальной студии"),
  404: problem("Вариант не найден"),
  422: problem("Операция озвучки недоступна"),
};

export function rejectRemoteNarrationRequest(
  c: Context,
  message = "Откройте озвучку в Bestgen.",
  noStore = true,
) {
  if (noStore) c.header("Cache-Control", "no-store");
  if (!allowsLocalRequest(c.req.header("Origin"))) return c.json({ message }, 403);
}

export async function localOperation<T>(c: Context, operation: () => Promise<T>) {
  const rejected = rejectRemoteNarrationRequest(c);
  if (rejected) return rejected;
  try {
    return await operation();
  } catch (error) {
    return c.json(
      { message: error instanceof Error ? error.message : "Операция озвучки недоступна." },
      422,
    );
  }
}

export function projectOperation<T>(
  c: Context,
  id: string,
  operation: (folder: string) => Promise<T>,
) {
  return localOperation(c, async () => {
    const project = findProject(id);
    if (!project) return c.json({ message: "Откройте вариант заново." }, 404);
    return operation(project.folder);
  });
}

export function audioResponse(file: Bun.BunFile, header?: string) {
  const headers = { "Accept-Ranges": "bytes", "Content-Type": file.type || "audio/wav" };
  if (!header)
    return new Response(file, { headers: { ...headers, "Content-Length": String(file.size) } });
  const range = /^bytes=(\d*)-(\d*)$/.exec(header);
  const from = range?.[1];
  const to = range?.[2];
  const start = from ? Number(from) : to ? Math.max(0, file.size - Number(to)) : file.size;
  const end = from && to ? Math.min(file.size - 1, Number(to)) : file.size - 1;
  if (
    start >= file.size ||
    end < start ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end)
  )
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${file.size}` },
    });
  return new Response(file.slice(start, end + 1), {
    status: 206,
    headers: {
      ...headers,
      "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${file.size}`,
    },
  });
}
