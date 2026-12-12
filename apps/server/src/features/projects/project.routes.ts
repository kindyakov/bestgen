import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { logger } from "@bestgen/logging";
import { allowsLocalRequest, isStudioOrigin } from "../../infrastructure/local-origin";
import { chooseFolder, FolderDialogError } from "../../infrastructure/windows-folder-dialog";
import {
  compositionPublishedAt,
  readPreview,
  videoPreviewFile,
} from "../compositions/composition-revisions";
import { prepareVideoPreview, videoPreviewReadyAt } from "../compositions/video-preview.service";
import { binary, jsonBody, jsonResponse } from "../../infrastructure/openapi";
import { openProjectSchema, projectVariantSchema } from "./project.contract";
import { registerProjectAssetRoutes } from "./project-asset.routes";
import {
  createProjectVariant,
  deleteProjectVariant,
  listProjectVariants,
  renameProjectVariant,
} from "./project-variants";
import { registerProjectWatchRoutes } from "./project-watch.routes";
import { openProject, ProjectError } from "./project.service";
import {
  projectTemplateCatalog,
  projectTemplateIds,
  projectTemplatePosterFile,
  renderTemplatePreview,
} from "./project-templates";
import {
  projectTemplateConfigSchema,
  templateFieldSchema,
  TemplateInputError,
} from "./project-templates/fields";
import { projectFormats } from "./starter-composition";

const previewLog = logger("preview");
const playerReady = createRoute({
  method: "post",
  path: "/preview/{projectId}/{revision}/player-ready",
  request: {
    params: z.object({ projectId: z.string(), revision: z.string() }),
    body: jsonBody(
      z.strictObject({
        mode: z.enum(["html", "video"]),
        loadMs: z.number().int().min(0).max(180_000),
      }),
    ),
  },
  responses: {
    204: { description: "Замер готовности плеера записан" },
    400: errorResponse("Некорректный замер"),
    403: errorResponse("Запрос не из локальной студии"),
    404: errorResponse("Ревизия не найдена"),
  },
});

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
            template: z.enum(projectTemplateIds).optional(),
            templateConfig: projectTemplateConfigSchema.optional(),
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

const templatePreview = createRoute({
  method: "get",
  path: "/projects/templates/{id}/preview",
  request: {
    params: z.object({ id: z.enum(projectTemplateIds) }),
    query: z.object({ format: z.enum(projectFormats), config: z.string().max(8000).optional() }),
  },
  responses: {
    200: {
      description: "HTML предпросмотра шаблона",
      content: { "text/html": { schema: z.string() } },
    },
    404: {
      description: "Шаблон или формат недоступен",
      content: { "text/plain": { schema: z.string() } },
    },
    422: errorResponse("Не удалось применить значения шаблона"),
  },
});
const templateFormatUrls = z.object({ "9:16": z.string(), "16:9": z.string() });

const variantsPath = "/projects/{id}/variants";
const currentVariantPath = "/projects/{id}/variant";
const variantParams = z.object({ id: z.string() });
const variantErrors = {
  400: errorResponse("Неверное название варианта"),
  403: errorResponse("Запрос не из локальной студии"),
  404: errorResponse("Проект не найден"),
  409: errorResponse("Вариант уже существует или папка недоступна"),
  422: errorResponse("Ошибки композиции"),
  500: errorResponse("Ошибка файловой системы"),
};

export function registerProjectRoutes(api: OpenAPIHono) {
  registerProjectAssetRoutes(api);
  registerProjectWatchRoutes(api);
  api.openapi(
    createRoute({
      method: "get",
      path: "/projects/templates",
      responses: {
        200: jsonResponse(
          z.object({
            templates: z.array(
              z.object({
                id: z.enum(projectTemplateIds),
                name: z.string(),
                description: z.string(),
                duration: z.number(),
                fields: z.array(templateFieldSchema),
                supportsLogo: z.boolean(),
                previewUrls: templateFormatUrls,
                posterUrls: templateFormatUrls,
              }),
            ),
          }),
          "Шаблоны новых проектов",
        ),
      },
    }),
    (c) =>
      c.json(
        {
          templates: projectTemplateCatalog.map((template) => {
            const path = `/api/bestgen${templatePreview.path.replace("{id}", template.id)}`;
            return {
              ...template,
              previewUrls: {
                "9:16": `${path}?format=9%3A16`,
                "16:9": `${path}?format=16%3A9`,
              },
              posterUrls: {
                "9:16": `/project-template-previews/${projectTemplatePosterFile(template.id, "9:16")}`,
                "16:9": `/project-template-previews/${projectTemplatePosterFile(template.id, "16:9")}`,
              },
            };
          }),
        },
        200,
      ),
  );
  api.openapi(
    templatePreview,
    async (c) => {
      const { id } = c.req.valid("param");
      const { format, config } = c.req.valid("query");
      try {
        const values =
          config === undefined ? undefined : projectTemplateConfigSchema.parse(JSON.parse(config));
        return c.html(await renderTemplatePreview(id, format, values), 200, {
          "Content-Security-Policy": previewPolicy,
          "X-Content-Type-Options": "nosniff",
          ...(config !== undefined && {
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
          }),
        });
      } catch (error) {
        const message =
          error instanceof TemplateInputError
            ? error.message
            : "Не удалось применить значения шаблона.";
        return c.json({ message }, 422);
      }
    },
    (result, c) => {
      if (!result.success) return c.text("Шаблон или формат недоступен.", 404);
    },
  );
  api.openapi(
    createRoute({
      method: "patch",
      path: currentVariantPath,
      request: {
        params: variantParams,
        body: jsonBody(z.object({ name: z.string().trim().min(1).max(72) })),
      },
      responses: {
        200: jsonResponse(
          z.object({ name: z.string(), variant: projectVariantSchema }),
          "Название варианта",
        ),
        ...variantErrors,
      },
    }),
    async (c) => {
      if (!allowsLocalRequest(c.req.header("Origin")))
        return c.json({ message: "Откройте проект из локальной студии Bestgen." }, 403);
      try {
        return c.json(
          await renameProjectVariant(c.req.valid("param").id, c.req.valid("json").name),
          200,
        );
      } catch (error) {
        if (error instanceof ProjectError) return c.json({ message: error.message }, error.status);
        return c.json({ message: "Не удалось переименовать вариант." }, 500);
      }
    },
  );
  api.openapi(
    createRoute({
      method: "delete",
      path: currentVariantPath,
      request: { params: variantParams },
      responses: {
        200: jsonResponse(openProjectSchema, "Основной ролик после удаления варианта"),
        ...variantErrors,
      },
    }),
    async (c) => {
      if (!allowsLocalRequest(c.req.header("Origin")))
        return c.json({ message: "Откройте проект из локальной студии Bestgen." }, 403);
      try {
        return c.json(await deleteProjectVariant(c.req.valid("param").id), 200);
      } catch (error) {
        if (error instanceof ProjectError) return c.json({ message: error.message }, error.status);
        return c.json({ message: "Не удалось переместить вариант в архив." }, 500);
      }
    },
  );
  api.openapi(
    createRoute({
      method: "get",
      path: variantsPath,
      request: { params: variantParams },
      responses: {
        200: jsonResponse(
          z.object({
            variants: z.array(
              z.object({ name: z.string(), folder: z.string(), format: z.string().optional() }),
            ),
          }),
          "Варианты проекта",
        ),
        ...variantErrors,
      },
    }),
    async (c) => {
      if (!allowsLocalRequest(c.req.header("Origin")))
        return c.json({ message: "Откройте проект из локальной студии Bestgen." }, 403);
      try {
        return c.json(await listProjectVariants(c.req.valid("param").id), 200);
      } catch (error) {
        if (error instanceof ProjectError) return c.json({ message: error.message }, error.status);
        return c.json({ message: "Не удалось прочитать варианты проекта." }, 500);
      }
    },
  );
  api.openapi(
    createRoute({
      method: "post",
      path: variantsPath,
      request: {
        params: variantParams,
        body: jsonBody(
          z.object({
            name: z.string().trim().min(1).max(72),
            mode: z.enum(["new", "duplicate"]),
            format: z.enum(projectFormats).optional(),
            template: z.enum(projectTemplateIds).optional(),
            templateConfig: projectTemplateConfigSchema.optional(),
          }),
        ),
      },
      responses: {
        200: jsonResponse(openProjectSchema, "Открытый вариант проекта"),
        ...variantErrors,
      },
    }),
    async (c) => {
      if (!allowsLocalRequest(c.req.header("Origin")))
        return c.json({ message: "Откройте проект из локальной студии Bestgen." }, 403);
      try {
        return c.json(
          await createProjectVariant(c.req.valid("param").id, c.req.valid("json")),
          200,
        );
      } catch (error) {
        if (error instanceof ProjectError) return c.json({ message: error.message }, error.status);
        return c.json({ message: "Не удалось сохранить вариант проекта." }, 500);
      }
    },
  );
  api.openapi(playerReady, (c) => {
    const origin = c.req.header("Origin");
    if (!origin || !isStudioOrigin(origin))
      return c.json({ message: "Откройте плеер из локальной студии Bestgen." }, 403);
    const { projectId, revision } = c.req.valid("param");
    const publishedAt = compositionPublishedAt(projectId, revision);
    if (publishedAt === undefined) return c.json({ message: "Ревизия не найдена." }, 404);
    const { mode, loadMs } = c.req.valid("json");
    const readyAt = mode === "video" ? videoPreviewReadyAt(projectId, revision) : undefined;
    const now = performance.now();
    previewLog.info(
      {
        projectId,
        revision,
        mode,
        loadMs,
        sincePublishedMs: Math.round(now - publishedAt),
        ...(readyAt !== undefined && { sinceVideoReadyMs: Math.round(now - readyAt) }),
      },
      "preview.player_ready",
    );
    return c.body(null, 204);
  });
  api.openapi(open, async (c) => {
    const origin = c.req.header("Origin");
    if (!allowsLocalRequest(origin)) {
      return c.json({ message: "Откройте проект из локальной студии Bestgen." }, 403);
    }
    try {
      const { folder, format, template, templateConfig } = c.req.valid("json");
      return c.json(await openProject(folder, { format, template, templateConfig }), 200);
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
      query: z.object({
        source: z.literal("1").optional().openapi({
          description: "Вернуть исходный index.html как текст.",
        }),
        status: z.string().optional().openapi({
          description: "Непустое значение запрашивает состояние WebM вместо готового файла.",
          example: "1",
        }),
      }),
    },
    responses: {
      200: {
        description: "HTML композиции, вложенный файл или состояние готового WebM",
        content: {
          "text/html": { schema: z.string() },
          "text/plain": { schema: z.string() },
          "video/webm": { schema: binary },
          "application/json": { schema: z.object({ status: z.literal("ready") }) },
          "*/*": { schema: binary },
        },
      },
      202: jsonResponse(
        z.object({ status: z.literal("preparing") }),
        "Кадры предпросмотра готовятся",
      ),
      404: { description: "Файл не найден" },
      422: errorResponse("Кадры предпросмотра недоступны"),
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
    let content: ReturnType<typeof readPreview>;
    const source = file === "index.html" && c.req.query("source") === "1";
    if (file === videoPreviewFile) {
      const video = prepareVideoPreview(projectId, revision);
      if (!video) return c.notFound();
      if (c.req.query("status") || video.status !== "ready") {
        c.header("Cache-Control", "no-store");
        c.header("Access-Control-Allow-Origin", "*");
        if (video.status === "failed") return c.json({ message: video.message }, 422);
        return c.json({ status: video.status }, video.status === "ready" ? 200 : 202);
      }
      content = video.file;
    } else {
      content = readPreview(projectId, revision, file, source);
    }
    if (!content) return c.notFound();
    return new Response(content, {
      headers: {
        "Content-Type": source
          ? "text/plain; charset=utf-8"
          : typeof content === "string"
            ? "text/html; charset=utf-8"
            : content.type,
        "Content-Security-Policy": previewPolicy,
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  });
}
