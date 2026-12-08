import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { allowsLocalRequest, isStudioOrigin } from "../../infrastructure/local-origin";
import { chooseFolder, FolderDialogError } from "../../infrastructure/windows-folder-dialog";
import { readPreview } from "../compositions/composition-revisions";
import { binary } from "../../infrastructure/openapi";
import { openProjectSchema } from "./project.contract";
import { registerProjectAssetRoutes } from "./project-asset.routes";
import { openProject, ProjectError } from "./project.service";
import { projectFormats } from "./starter-composition";

const pickFolder = createRoute({
  method: "post",
  path: "/projects/pick-folder",
  responses: {
    200: {
      description: "Выбранная папка или отмена диалога",
      content: { "application/json": { schema: z.object({ folder: z.string().nullable() }) } },
    },
    403: errorResponse("Запрос не из локальной студии"),
    409: errorResponse("Диалог уже открыт"),
    500: errorResponse("Ошибка открытия диалога"),
    501: errorResponse("Системный диалог поддерживается в Windows"),
  },
});

function errorResponse(description: string) {
  return {
    description,
    content: { "application/json": { schema: z.object({ message: z.string() }) } },
  };
}

const open = createRoute({
  method: "post",
  path: "/projects/open",
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({
            folder: z.string().trim().min(1),
            format: z.enum(projectFormats).optional().openapi({
              description: "Формат начальной композиции для пустой папки. По умолчанию 9:16.",
            }),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Открытый проект",
      content: { "application/json": { schema: openProjectSchema } },
    },
    400: errorResponse("Неверный путь"),
    403: errorResponse("Запрос не из локальной студии"),
    404: errorResponse("Папка не найдена"),
    409: errorResponse("Папка не содержит композицию"),
    422: errorResponse("Ошибки композиции"),
    500: errorResponse("Ошибка файловой системы"),
  },
});

const previewPolicy = [
  "sandbox allow-scripts",
  "default-src 'none'",
  "script-src 'unsafe-inline' 'self'",
  "style-src 'unsafe-inline' 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

export function registerProjectRoutes(api: OpenAPIHono) {
  registerProjectAssetRoutes(api);
  api.openapi(open, async (c) => {
    const origin = c.req.header("Origin");
    if (!allowsLocalRequest(origin)) {
      return c.json({ message: "Откройте проект из локальной студии Bestgen." }, 403);
    }
    try {
      const { folder, format } = c.req.valid("json");
      return c.json(await openProject(folder, format), 200);
    } catch (error) {
      if (error instanceof ProjectError) return c.json({ message: error.message }, error.status);
      return c.json({ message: "Не удалось прочитать или подготовить папку проекта." }, 500);
    }
  });

  api.openapi(pickFolder, async (c) => {
    const origin = c.req.header("Origin");
    if (!origin || !isStudioOrigin(origin)) {
      return c.json({ message: "Откройте диалог из локальной студии Bestgen." }, 403);
    }
    try {
      return c.json({ folder: await chooseFolder(c.req.raw.signal) }, 200);
    } catch (error) {
      if (error instanceof FolderDialogError)
        return c.json({ message: error.message }, error.status);
      return c.json({ message: "Не удалось открыть системный диалог выбора папки." }, 500);
    }
  });

  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/preview/{projectId}/{revision}/{file}",
    request: {
      params: z.object({
        projectId: z.string(),
        revision: z.string(),
        file: z
          .string()
          .openapi({ description: "Путь файла внутри ревизии, включая вложенные папки." }),
      }),
    },
    responses: {
      200: {
        description: "HTML композиции или вложенный файл",
        content: {
          "text/html": { schema: z.string() },
          "*/*": { schema: binary },
        },
      },
      404: { description: "Файл не найден" },
    },
  });
  api.get("/preview/:projectId/:revision/*", (c) => {
    const { projectId, revision } = c.req.param();
    const prefix = `/preview/${projectId}/${revision}/`;
    const pathname = new URL(c.req.url).pathname;
    if (!pathname.startsWith(prefix)) return c.notFound();
    let file: string;
    try {
      file = decodeURIComponent(pathname.slice(prefix.length));
    } catch {
      return c.notFound();
    }
    const content = readPreview(projectId, revision, file);
    if (!content) return c.notFound();
    return new Response(content, {
      headers: {
        "Content-Type": typeof content === "string" ? "text/html; charset=utf-8" : content.type,
        "Content-Security-Policy": previewPolicy,
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  });
}
