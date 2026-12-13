import { createHash } from "node:crypto";
import { z, type OpenAPIHono } from "@hono/zod-openapi";
import { chatAgentIssue } from "@bestgen/workerdeck";
import { chatFileLimit, chatFileProblem, chatUploadSize } from "@bestgen/workerdeck/attachments";
import type { ChatState } from "@bestgen/workerdeck/chat";
import { bodyLimit } from "hono/body-limit";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { binary, jsonBody, jsonResponse, problem } from "../../infrastructure/openapi";
import { openProjectSchema } from "../projects/project.contract";
import { findProject } from "../projects/project.service";
import { chatHistoryUpdate } from "./chat-history";
import { chatImageId } from "./chat-images";
import {
  answerQuestion,
  chatAgentOptions,
  chatImage,
  clearChatContext,
  decidePermission,
  interruptChat,
  readChat,
  sendChat,
  undoTurn,
} from "./chat.service";

const engineSchema = z.enum(["codex", "claude"]);
const send = z.object({
  text: z.string().trim().max(100_000),
  render: z.boolean().optional(),
  operation: z.enum(["edit", "narrate", "export", "narrate-and-export"]).optional(),
  scene: z.object({ id: z.string().min(1).max(1000), revision: z.string().min(1) }).optional(),
  duration: z.number().positive().max(7200).optional(),
  model: z.string().trim().min(1).max(200).optional(),
  reasoningEffort: z.string().trim().min(1).max(80).nullable().optional(),
  publish: z
    .object({
      folder: z.string(),
      collectionId: z.uuid(),
      file: z.string().min(1),
      kind: z.enum(["style", "image", "audio", "settings"]),
      replaceId: z.uuid().optional(),
    })
    .optional(),
});
const permission = z.object({ permission: z.string(), allow: z.boolean() });
const questionAnswer = z.object({
  requestId: z.string().min(1).max(200),
  answers: z
    .array(z.array(z.string().trim().min(1).max(10_000)).min(1).max(30))
    .max(30)
    .optional(),
});
const undo = z.object({ turn: z.uuid(), force: z.boolean() });
const toolStatus = z.enum(["running", "settled", "failed"]);
const toolResult = z.object({
  text: z.string(),
  isError: z.boolean(),
  truncated: z.boolean().optional(),
  totalChars: z.number().optional(),
});
const contextUsage = z.object({
  totalTokens: z.number().int().nonnegative(),
  maxTokens: z.number().int().positive(),
  model: z.string().optional(),
});
const chatState = z.object({
  messages: z.array(
    z.union([
      z.object({
        id: z.string(),
        role: z.enum(["author", "agent"]),
        text: z.string(),
        turn: z.string().optional(),
        createdAt: z.number().optional(),
        attachmentNames: z.array(z.string()).optional(),
        attachments: z
          .array(z.object({ name: z.string(), imageId: z.string().optional() }))
          .optional(),
      }),
      z.object({
        id: z.string(),
        kind: z.literal("tool"),
        name: z.string(),
        status: toolStatus,
        input: z.unknown().optional(),
        result: toolResult.optional(),
      }),
      z.object({
        id: z.string(),
        kind: z.literal("result"),
        failed: z.boolean(),
        durationMs: z.number(),
        totalCostUsd: z.number(),
      }),
    ]),
  ),
  running: z.boolean(),
  available: z.boolean(),
  canInterrupt: z.boolean().optional(),
  streamingText: z.string().optional(),
  contextUsage: contextUsage.optional(),
  issue: z.string().optional(),
  reload: z.string().optional(),
  exportId: z.string().optional(),
  permission: z
    .object({ id: z.string(), name: z.string(), description: z.string().optional() })
    .optional(),
  question: z
    .object({
      id: z.string(),
      expiresAt: z.number().optional(),
      questions: z.array(
        z.object({
          question: z.string(),
          header: z.string().optional(),
          options: z.array(z.object({ label: z.string(), description: z.string().optional() })),
          multiSelect: z.boolean().optional(),
        }),
      ),
    })
    .optional(),
  subagents: z
    .array(
      z.object({
        id: z.string(),
        turn: z.string(),
        name: z.string().optional(),
        task: z.string().optional(),
        status: z.enum(["running", "done", "failed", "unknown"]),
        result: z.string().optional(),
      }),
    )
    .optional(),
  undo: z.string().optional(),
});
const chatPoll = chatState.extend({
  cursor: z.string(),
  messages: chatState.shape.messages.optional(),
  changes: z
    .array(
      z.union([
        z.object({
          index: z.number().int().nonnegative(),
          entry: chatState.shape.messages.element,
        }),
        z.object({
          index: z.number().int().nonnegative(),
          status: toolStatus,
          result: toolResult.optional(),
        }),
      ]),
    )
    .optional(),
});
const historyQuery = z.object({
  since: z
    .string()
    .optional()
    .openapi({ description: "Курсор истории чата. Пустая строка запрашивает начальный снимок." }),
});
const params = z.object({ id: z.string(), engine: engineSchema });
const imageParams = params.extend({ imageId: z.string().regex(chatImageId) });
const notFound = { description: "Проект или агент не найден" };
const failures = {
  403: problem("Запрос не из локальной студии"),
  404: notFound,
  422: problem("Операция чата не выполнена"),
};

function chatPollState(chat: ChatState, available: boolean, since: string, issue?: string) {
  const { messages: _messages, ...state } = chat;
  const { cursor, ...history } = chatHistoryUpdate(chat, since);
  return { status: { ...state, available, cursor, ...(issue && { issue }) }, history };
}

export function registerChatRoutes(api: OpenAPIHono) {
  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/projects/{id}/chat/{engine}/images/{imageId}",
    request: { params: imageParams },
    responses: {
      200: {
        description: "Изображение из истории чата",
        content: {
          "image/png": { schema: binary },
          "image/jpeg": { schema: binary },
          "image/webp": { schema: binary },
          "image/gif": { schema: binary },
        },
      },
      404: notFound,
    },
  });
  api.get("/projects/:id/chat/:engine/images/:imageId", async (c) => {
    const request = imageParams.safeParse(c.req.param());
    if (!request.success || !findProject(request.data.id)) return c.notFound();
    const { id, engine, imageId } = request.data;
    const image = await chatImage(id, engine, imageId);
    if (!image) return c.notFound();
    return new Response(image, {
      headers: {
        "Content-Type": image.type,
        "Cache-Control": "private, max-age=31536000, immutable",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
  api.use(
    "/projects/:id/chat/:engine/send",
    bodyLimit({
      maxSize: chatUploadSize + 1024 * 1024,
      onError: (c) =>
        c.json({ message: "Вложения должны занимать не больше 20 МБ суммарно." }, 413),
    }),
  );
  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/projects/{id}/chat/{engine}",
    request: {
      params,
      query: historyQuery,
      headers: z.object({ "if-none-match": z.string().optional() }),
    },
    responses: {
      200: {
        ...jsonResponse(z.union([chatPoll, chatState]), "Состояние чата и изменения истории"),
        headers: { ETag: { schema: { type: "string" } } },
      },
      304: { description: "Состояние чата и история не изменились" },
      404: notFound,
    },
  });
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/chat/{engine}/send",
    request: {
      params,
      query: historyQuery,
      body: {
        required: true,
        content: {
          ...jsonBody(send).content,
          "multipart/form-data": {
            schema: z.object({
              payload: z.string().openapi({ description: "JSON с параметрами отправки" }),
              files: z.array(binary).max(chatFileLimit).optional(),
            }),
          },
        },
      },
    },
    responses: {
      ...failures,
      202: jsonResponse(z.union([chatPoll, chatState]), "Запрос принят"),
      409: problem("Требуется установка агента или вход"),
      413: problem("Превышен допустимый размер вложений"),
    },
  });
  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/projects/{id}/chat/{engine}/options",
    request: { params },
    responses: {
      200: jsonResponse(
        z.object({
          models: z.array(
            z.object({
              value: z.string(),
              displayName: z.string(),
              reasoningEfforts: z.array(z.string()).optional(),
            }),
          ),
          model: z.string().optional(),
          contextUsage: contextUsage.optional(),
          clearContext: z.boolean().optional(),
          reasoningEffort: z.string().optional(),
          reasoningEfforts: z.array(z.string()),
          accepts: z.array(z.string()),
          skills: z.array(z.object({ name: z.string(), description: z.string().optional() })),
        }),
        "Доступные модели агента",
      ),
      404: notFound,
      409: problem("Требуется установка агента или вход"),
      503: problem("Настройки WorkerDeck недоступны"),
    },
  });
  for (const [action, schema, title] of [
    ["permission", permission, "Ответ на запрос разрешения"],
    ["question", questionAnswer, "Ответ на уточнение Codex"],
    ["interrupt", z.object({}), "Остановка запроса"],
  ] as const) {
    api.openAPIRegistry.registerPath({
      method: "post",
      path: `/projects/{id}/chat/{engine}/${action}`,
      request: { params, body: jsonBody(schema) },
      responses: { ...failures, 200: jsonResponse(z.object({ ok: z.literal(true) }), title) },
    });
  }
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/chat/{engine}/clear",
    request: { params, body: jsonBody(z.object({})) },
    responses: { ...failures, 200: jsonResponse(chatState, "Новый контекст Codex") },
  });
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/chat/{engine}/undo",
    request: { params, body: jsonBody(undo) },
    responses: {
      ...failures,
      200: jsonResponse(
        z.union([
          z.object({ project: openProjectSchema }),
          z.object({ conflicts: z.array(z.string()) }),
        ]),
        "Результат отмены",
      ),
    },
  });
  api.get("/projects/:id/chat/:engine/options", async (c) => {
    const engine = engineSchema.safeParse(c.req.param("engine"));
    const id = c.req.param("id");
    const project = findProject(id);
    if (!engine.success || !project) return c.notFound();
    // Codex can still show the fallback catalog. Sending requires a working login.
    if (engine.data !== "codex") {
      const issue = await chatAgentIssue(engine.data);
      if (issue) return c.json({ message: issue }, 409);
    }
    try {
      return c.json(await chatAgentOptions(id, engine.data, project.folder));
    } catch {
      return c.json({ message: "Не удалось получить модели WorkerDeck." }, 503);
    }
  });
  api.get("/projects/:id/chat/:engine", async (c) => {
    const engine = engineSchema.safeParse(c.req.param("engine"));
    const id = c.req.param("id");
    if (!engine.success || !findProject(id)) return c.notFound();
    const issue = await chatAgentIssue(engine.data);
    const available = issue === undefined;
    const chat = await readChat(id, engine.data);
    const since = c.req.query("since");
    if (since === undefined) return c.json({ ...chat, available, ...(issue && { issue }) });

    const { status, history } = chatPollState(chat, available, since, issue);
    const etag = `W/"${createHash("sha256").update(JSON.stringify(status)).digest("hex")}"`;
    c.header("ETag", etag);
    c.header("Cache-Control", "no-store");
    if (
      since === status.cursor &&
      c.req
        .header("If-None-Match")
        ?.split(",")
        .some((tag) => tag.trim() === etag)
    )
      return c.body(null, 304);
    return c.json({ ...status, ...history });
  });
  api.post("/projects/:id/chat/:engine/:action", async (c) => {
    if (!allowsLocalRequest(c.req.header("Origin")))
      return c.json({ message: "Откройте чат в Bestgen." }, 403);
    const engine = engineSchema.safeParse(c.req.param("engine"));
    const id = c.req.param("id");
    if (!engine.success || !findProject(id)) return c.notFound();
    try {
      const action = c.req.param("action");
      if (action === "send") {
        const issue = await chatAgentIssue(engine.data);
        if (issue) return c.json({ message: issue }, 409);
        const multipart = c.req.header("Content-Type")?.startsWith("multipart/form-data");
        const form = multipart ? await c.req.formData() : undefined;
        const files = z
          .array(z.instanceof(File))
          .max(chatFileLimit)
          .parse(form?.getAll("files") ?? []);
        if (files.reduce((bytes, file) => bytes + file.size, 0) > chatUploadSize)
          return c.json({ message: "Вложения должны занимать не больше 20 МБ суммарно." }, 413);
        const invalid = files.map(chatFileProblem).find(Boolean);
        if (invalid) return c.json({ message: invalid }, 422);
        const parameters = form
          ? JSON.parse(z.string().parse(form.get("payload")))
          : await c.req.json();
        const { text, ...options } = send.parse(parameters);
        if (!text && !files.length)
          return c.json({ message: "Введите задачу или прикрепите файл." }, 422);
        const chat = await sendChat(id, engine.data, text, { ...options, files });
        const since = c.req.query("since");
        if (since === undefined) return c.json({ ...chat, available: true }, 202);
        const { status, history } = chatPollState(chat, true, since);
        return c.json({ ...status, ...history }, 202);
      }
      const body = await c.req.json();
      if (action === "clear") {
        z.object({}).parse(body);
        const chat = await clearChatContext(id, engine.data);
        return c.json({ ...chat, available: true });
      }
      if (action === "question") {
        const { requestId, answers } = questionAnswer.parse(body);
        await answerQuestion(id, engine.data, requestId, answers);
        return c.json({ ok: true });
      }
      if (action === "permission") {
        const decision = permission.parse(body);
        decidePermission(id, engine.data, decision.permission, decision.allow);
        return c.json({ ok: true });
      }
      if (action === "interrupt") {
        interruptChat(id, engine.data);
        return c.json({ ok: true });
      }
      if (action === "undo") {
        const { turn, force } = undo.parse(body);
        return c.json(await undoTurn(id, engine.data, turn, force));
      }
      return c.notFound();
    } catch (error) {
      return c.json({ message: error instanceof Error ? error.message : "Сбой чата." }, 422);
    }
  });
}
