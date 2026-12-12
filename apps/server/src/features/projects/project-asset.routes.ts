import { childEnvironment } from "../../../../../scripts/child-env";
import { type OpenAPIHono, z } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { lstat, mkdir, writeFile } from "node:fs/promises";
import { join, parse } from "node:path";
import { isStudioOrigin } from "../../infrastructure/local-origin";
import { binary, jsonResponse, problem } from "../../infrastructure/openapi";
import { findProject } from "./project.service";

const params = z.object({ id: z.string() });
const uploadLimit = 20 * 1024 * 1024;

export function registerProjectAssetRoutes(api: OpenAPIHono) {
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/images",
    request: {
      params,
      body: {
        required: true,
        content: { "multipart/form-data": { schema: z.object({ file: binary }) } },
      },
    },
    responses: {
      200: jsonResponse(z.object({ path: z.string() }), "Сохранённое изображение"),
      400: problem("Недопустимый файл"),
      403: problem("Запрос не из локальной студии"),
      404: problem("Проект не открыт"),
      409: problem("Путь assets занят"),
      413: problem("Превышен размер для загрузки"),
      500: problem("Ошибка сохранения"),
    },
  });
  api.post(
    "/projects/:id/images",
    bodyLimit({
      maxSize: uploadLimit + 65536,
      onError: (c) => c.json({ message: "Файл больше 20 МБ." }, 413),
    }),
    async (c) => {
      if (!isStudioOrigin(c.req.header("Origin") ?? ""))
        return c.json({ message: "Откройте проект из локальной студии." }, 403);
      const project = findProject(c.req.param("id"));
      if (!project) return c.json({ message: "Проект не открыт." }, 404);
      const file = (await c.req.formData().catch(() => null))?.get("file");
      if (
        !(file instanceof File) ||
        !file.size ||
        file.size > uploadLimit ||
        [...file.name].some((character) => character.charCodeAt(0) < 32) ||
        !/^[^./\\:*?"<>|][^/\\:*?"<>|]*\.(png|jpe?g|webp|gif|avif)$/i.test(file.name) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(file.name)
      )
        return c.json(
          { message: "Выберите изображение PNG, JPEG, WebP, GIF или AVIF до 20 МБ." },
          400,
        );
      const directory = join(project.folder, "assets");
      try {
        await mkdir(directory);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "ENOENT") return c.json({ message: "Папка проекта недоступна." }, 404);
        if (code !== "EEXIST") throw error;
      }
      if (!(await lstat(directory)).isDirectory())
        return c.json({ message: "assets должна быть папкой внутри проекта." }, 409);
      const { name, ext } = parse(file.name);
      const bytes = new Uint8Array(await file.arrayBuffer());
      for (let n = 1; ; n++) {
        const filename = n === 1 ? file.name : `${name} (${n})${ext}`;
        try {
          await writeFile(join(directory, filename), bytes, { flag: "wx" });
          return c.json({ path: "assets/" + filename });
        } catch (error) {
          if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
        }
      }
    },
  );
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/explorer",
    request: { params },
    responses: {
      200: jsonResponse(z.object({ opened: z.boolean() }), "Папка открыта"),
      403: problem("Запрос не из локальной студии"),
      404: problem("Проект не открыт"),
      500: problem("Ошибка запуска Проводника"),
      501: problem("Проводник доступен в Windows"),
    },
  });
  api.post("/projects/:id/explorer", (c) => {
    if (!isStudioOrigin(c.req.header("Origin") ?? ""))
      return c.json({ message: "Откройте проект из локальной студии." }, 403);
    const project = findProject(c.req.param("id"));
    if (!project) return c.json({ message: "Проект не открыт." }, 404);
    if (process.platform !== "win32")
      return c.json({ message: "Проводник доступен в Windows." }, 501);
    Bun.spawn(["explorer.exe", project.folder], {
      env: childEnvironment(),
      stdout: "ignore",
      stderr: "ignore",
    }).unref();
    return c.json({ opened: true });
  });
}
