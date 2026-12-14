import { createHash } from "node:crypto";
import { z, type OpenAPIHono } from "@hono/zod-openapi";
import { chatAgentIssue } from "@bestgen/workerdeck";
import { chatFileLimit, chatFileProblem, chatUploadSize } from "@bestgen/workerdeck/attachments";
import type { ChatState } from "@bestgen/workerdeck/chat";
import { bodyLimit } from "hono/body-limit";
import { allowsLocalRequest } from "../../infrastructure/local-origin";
import { findProject } from "../projects/project.service";
import { chatHistoryUpdate } from "./history/chat-history";
import {
  answerQuestion,
  chatAgentOptions,
  chatImage,
  clearChatContext,
  closeInteractiveChat,
  compactChatContext,
  decidePermission,
  interruptChat,
  readChat,
  sendChat,
  sendInteractiveChat,
  cancelInteractiveChat,
  undoTurn,
} from "./chat.service";
import { registerInteractiveMediaRoutes } from "./interactive/media/media.routes";
import {
  compact,
  closeInteractiveMessage,
  engineSchema,
  imageParams,
  interactiveAnswer,
  cancelInteractiveAnswer,
  permission,
  questionAnswer,
  registerChatContract,
  send,
  undo,
} from "./http/contract";

function chatPollState(chat: ChatState, available: boolean, since: string, issue?: string) {
  const { messages: _messages, ...state } = chat;
  const { cursor, ...history } = chatHistoryUpdate(chat, since);
  return { status: { ...state, available, cursor, ...(issue && { issue }) }, history };
}

export function registerChatRoutes(api: OpenAPIHono) {
  registerInteractiveMediaRoutes(api);
  registerChatContract(api);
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
  api.use(
    "/projects/:id/chat/:engine/interactive",
    bodyLimit({
      maxSize: 64 * 1024,
      onError: (c) => c.json({ message: "Ответ на карточку слишком большой." }, 413),
    }),
  );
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
      if (
        action === "interactive" ||
        action === "interactive-cancel" ||
        action === "interactive-close"
      ) {
        if (action === "interactive") {
          const issue = await chatAgentIssue(engine.data);
          if (issue) return c.json({ message: issue }, 409);
        }
        const chat =
          action === "interactive-cancel"
            ? await cancelInteractiveChat(id, engine.data, cancelInteractiveAnswer.parse(body))
            : action === "interactive-close"
              ? await closeInteractiveChat(
                  id,
                  engine.data,
                  closeInteractiveMessage.parse(body).messageId,
                )
              : await sendInteractiveChat(id, engine.data, interactiveAnswer.parse(body));
        const since = c.req.query("since");
        if (since === undefined) return c.json({ ...chat, available: true }, 202);
        const { status, history } = chatPollState(chat, true, since);
        return c.json({ ...status, ...history }, 202);
      }
      if (action === "compact") {
        const { messageId } = compact.parse(body);
        const chat = await compactChatContext(id, engine.data, messageId);
        const since = c.req.query("since");
        if (since === undefined) return c.json({ ...chat, available: true }, 202);
        const { status, history } = chatPollState(chat, true, since);
        return c.json({ ...status, ...history }, 202);
      }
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
