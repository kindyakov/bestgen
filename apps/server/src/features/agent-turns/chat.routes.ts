import { z, type OpenAPIHono } from "@hono/zod-openapi";
import { chatFileLimit, chatFileProblem, chatUploadSize } from "@bestgen/workerdeck/attachments";
import { bodyLimit } from "hono/body-limit";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { binary, jsonBody, jsonResponse, problem } from "../../infrastructure/openapi";
import { openProjectSchema } from "../projects/project.contract";
import { findProject } from "../projects/project.service";
import {
  chatAgentOptions,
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
  duration: z.number().positive().max(7200).optional(),
  model: z.string().trim().min(1).max(200).optional(),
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
const undo = z.object({ turn: z.uuid(), force: z.boolean() });
const chatState = z.object({
  messages: z.array(
    z.union([
      z.object({
        id: z.string(),
        role: z.enum(["author", "agent"]),
        text: z.string(),
        turn: z.string().optional(),
        attachmentNames: z.array(z.string()).optional(),
      }),
      z.object({
        id: z.string(),
        kind: z.literal("tool"),
        name: z.string(),
        status: z.enum(["running", "settled", "failed"]),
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
  issue: z.string().optional(),
  reload: z.string().optional(),
  exportId: z.string().optional(),
  permission: z
    .object({ id: z.string(), name: z.string(), description: z.string().optional() })
    .optional(),
  undo: z.string().optional(),
});
const params = z.object({ id: z.string(), engine: engineSchema });
const notFound = { description: "Проект или агент не найден" };
const failures = {
  403: problem("Запрос не из локальной студии"),
  404: notFound,
  422: problem("Операция чата не выполнена"),
};

let claudeAuth: boolean | undefined;
let checkedAt = 0;
async function claudeAvailable() {
  if (claudeAuth !== undefined && Date.now() - checkedAt < 15_000) return claudeAuth;
  checkedAt = Date.now();
  try {
    const child = Bun.spawn(["claude", "auth", "status", "--json"], {
      stdout: "pipe",
      stderr: "ignore",
      timeout: 5000,
    });
    const [exit, output] = await Promise.all([child.exited, new Response(child.stdout).text()]);
    claudeAuth = exit === 0 && JSON.parse(output).loggedIn === true;
  } catch {
    claudeAuth = false;
  }
  return claudeAuth;
}

export function registerChatRoutes(api: OpenAPIHono) {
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
    request: { params },
    responses: { 200: jsonResponse(chatState, "Состояние чата"), 404: notFound },
  });
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/projects/{id}/chat/{engine}/send",
    request: {
      params,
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
      202: jsonResponse(chatState, "Запрос принят"),
      409: problem("Claude Code требует локального входа"),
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
          models: z.array(z.object({ value: z.string(), displayName: z.string() })),
          model: z.string().optional(),
          accepts: z.array(z.string()),
        }),
        "Доступные модели агента",
      ),
      404: notFound,
      409: problem("Claude Code требует локального входа"),
      503: problem("Настройки WorkerDeck недоступны"),
    },
  });
  for (const [action, schema, title] of [
    ["permission", permission, "Ответ на запрос разрешения"],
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
    if (!engine.success || !findProject(id)) return c.notFound();
    if (engine.data === "claude" && !(await claudeAvailable()))
      return c.json({ message: "Claude Code требует локального входа." }, 409);
    try {
      return c.json(await chatAgentOptions(id, engine.data));
    } catch {
      return c.json({ message: "Не удалось получить модели WorkerDeck." }, 503);
    }
  });
  api.get("/projects/:id/chat/:engine", async (c) => {
    const engine = engineSchema.safeParse(c.req.param("engine"));
    const id = c.req.param("id");
    if (!engine.success || !findProject(id)) return c.notFound();
    const available = engine.data !== "claude" || (await claudeAvailable());
    return c.json({ ...(await readChat(id, engine.data)), available });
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
        if (engine.data === "claude" && !(await claudeAvailable()))
          return c.json({ message: "Claude Code требует локального входа." }, 409);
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
        return c.json(
          { ...(await sendChat(id, engine.data, text, { ...options, files })), available: true },
          202,
        );
      }
      const body = await c.req.json();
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
