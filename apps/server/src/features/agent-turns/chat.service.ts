import { randomUUID } from "node:crypto";
import type {
  CancelInteractiveRequest,
  InteractiveRequest,
} from "@bestgen/interactive-chat/message";
import { workerDeck } from "@bestgen/workerdeck";
import { clearCodexContext } from "@bestgen/workerdeck/codex-interactions";
import type { ChatAttachment, ChatState as Chat } from "@bestgen/workerdeck/chat";
import { chatFileKind, chatFileTypes } from "@bestgen/workerdeck/attachments";
import { errorKind, logger } from "@bestgen/logging";
import { findProject, openSavedProject, tryLockProject } from "../projects/project.service";
import { trackAppendedMessages, trackChangedMessages } from "./history/chat-history";
import { readChatImage, saveChatAttachments } from "./history/chat-images";
import { chatSkills } from "./session/chat-skills";
import {
  compactContext,
  compactionTarget,
  reconcileCompaction,
  restoreCompaction,
} from "./session/chat-compaction";
import { codexCatalog, sessionModel } from "./session/codex-catalog";
import {
  acceptedCompaction,
  checkpointChat,
  loadChat,
  persistChat,
  conversationDirectory,
} from "./history/chat-storage";
export { persistChat } from "./history/chat-storage";
import { readTurnId } from "./edits/turn-receipt";
import { restoreTurnEdit } from "./edits/turn-edit";
import {
  agentSession,
  contextReading,
  reconcileTurn,
  sameInteractiveSession,
  type Engine,
} from "./session/chat-session";
export type { Engine } from "./session/chat-session";
import { prepareInteractiveReply } from "./interactive/reply";
import { closeInteractiveCard } from "./interactive/close-card";
import { applyStyleDocument } from "../video-brief/style-application";
import { applyStyleAction } from "@bestgen/interactive-chat/catalog";
import { libraryMaterialCopy, resolveInteractiveMaterial } from "./interactive/materials";
import {
  cancelInteractiveReply,
  deliverNextInteractiveReply,
  enqueueInteractiveReply,
  hasCanceledInteractiveReply,
} from "./interactive/delivery";
import { runAgent, type SendOptions } from "./execution/run-agent";
import * as controls from "./execution/request-control";
export type { SendOptions } from "./execution/run-agent";

const chats = new Map<string, Chat>();
const log = logger("agent-turns");
const key = (id: string, engine: Engine) => `${id}-${engine}`;

export async function chatAgentOptions(id: string, engine: Engine, folder: string) {
  const client = await workerDeck();
  const [{ profile }, sessions, skills, catalog] = await Promise.all([
    client.getProfile(engine),
    client.listSessions(),
    chatSkills(folder, engine),
    engine === "codex" ? codexCatalog() : undefined,
  ]);
  const session = agentSession(sessions, id, engine);
  return {
    models:
      catalog?.models ??
      (profile.models ?? []).map(({ value, displayName, reasoningEfforts }) => ({
        value,
        displayName,
        reasoningEfforts,
      })),
    model: sessionModel(catalog, session?.model) ?? profile.defaultModel,
    contextUsage: contextReading(session?.contextUsage, session?.model),
    clearContext: engine === "codex" && profile.capabilities?.clearContext === true,
    compactContext: Boolean(compactionTarget(engine, profile.capabilities, session).session),
    reasoningEffort: session?.effort ?? undefined,
    reasoningEfforts: profile.capabilities?.reasoningEfforts ?? [],
    skills,
    accepts: chatFileTypes.filter((type) =>
      profile.capabilities?.attachments.includes(chatFileKind(type)),
    ),
  };
}

export function chatImage(id: string, engine: Engine, imageId: string) {
  return readChatImage(conversationDirectory(id, engine), imageId);
}

export async function readChat(id: string, engine: Engine): Promise<Chat> {
  const identity = key(id, engine);
  const project = findProject(id);
  const active = chats.get(identity);
  if (active?.running) {
    await reconcileCompaction(active, id, engine);
    const reconciled = await reconcileTurn(active, id, engine);
    if (!reconciled.running) resumeInteractiveQueue(id, engine, reconciled);
    return reconciled;
  }
  const receipt = project ? await readTurnId(project.folder, engine) : undefined;
  if (active) {
    if (!active.running && receipt !== undefined && active.undo !== (receipt ?? undefined)) {
      active.undo = receipt ?? undefined;
      active.reload = receipt ?? randomUUID();
    }
    return reconcileTurn(active, id, engine);
  }
  const { pendingTurn, compaction, ...loaded } = await loadChat(id, engine, receipt);
  const current = chats.get(identity);
  if (current) {
    await reconcileCompaction(current, id, engine);
    return reconcileTurn(current, id, engine);
  }
  if (compaction && compaction !== "unknown")
    restoreCompaction(loaded, { kind: "check-session", sessionId: compaction.sessionId });
  chats.set(identity, loaded);
  return pendingTurn
    ? reconcileTurn(loaded, id, engine, pendingTurn)
    : reconcileCompaction(loaded, id, engine);
}

export async function sendInteractiveChat(id: string, engine: Engine, request: InteractiveRequest) {
  if (engine !== "codex") throw new Error("Интерактивные сообщения доступны с Codex.");
  const project = findProject(id);
  if (!project) throw new Error("Откройте проект заново.");
  const chat = await readChat(id, engine);
  if (chat.running) {
    if (request.action === applyStyleAction)
      throw new Error("Дождитесь завершения активного запроса Codex.");
    const asset =
      "asset" in request.values && request.values.asset
        ? await resolveInteractiveMaterial(
            project.folder,
            request.values.asset,
            request.libraryFolder,
          )
        : undefined;
    if (chat.running) {
      enqueueInteractiveReply(chat, request, asset);
      return chat;
    }
  }
  return sendChat(id, engine, "", { messageId: request.submissionId }, request);
}

export async function cancelInteractiveChat(
  id: string,
  engine: Engine,
  request: CancelInteractiveRequest,
) {
  const chat = await readChat(id, engine);
  cancelInteractiveReply(chat, request);
  return chat;
}

export async function closeInteractiveChat(id: string, engine: Engine, messageId: string) {
  const chat = await readChat(id, engine);
  const unlock = tryLockProject(id);
  if (!unlock && !chat.running) throw new Error("Дождитесь завершения активного запроса.");
  try {
    const index = chat.messages.findIndex(({ id }) => id === messageId);
    await closeInteractiveCard(chat, index, () => checkpointChat(id, engine, chat));
    return chat;
  } finally {
    unlock?.();
  }
}

function resumeInteractiveQueue(id: string, engine: Engine, chat: Chat) {
  void deliverNextInteractiveReply(chat, (request, deliveryId) =>
    sendChat(id, engine, "", { messageId: deliveryId }, request, deliveryId),
  );
}

export async function sendChat(
  id: string,
  engine: Engine,
  text: string,
  options: SendOptions,
  interactive?: InteractiveRequest,
  deliveryId?: string,
) {
  if (
    options.scene &&
    ((options.operation && options.operation !== "edit") || options.render || options.publish)
  )
    throw new Error("Выберите отдельный запрос для экспорта, озвучки или публикации.");
  const project = findProject(id);
  if (!project) throw new Error("Откройте проект заново.");
  const unlock = tryLockProject(id);
  if (!unlock) throw new Error("Предыдущая правка проекта ещё выполняется.");
  let chat: Chat;
  let attachments: ChatAttachment[] | undefined;
  let reply: ReturnType<typeof prepareInteractiveReply> | undefined;
  let expectedSession: Parameters<typeof runAgent>[7];
  try {
    chat = await readChat(id, engine);
    if (chat.running) throw new Error("Предыдущая правка проекта ещё выполняется.");
    if (interactive) {
      if (engine !== "codex") throw new Error("Интерактивные сообщения доступны с Codex.");
      const asset =
        "asset" in interactive.values && interactive.values.asset
          ? await resolveInteractiveMaterial(
              project.folder,
              interactive.values.asset,
              interactive.libraryFolder,
            )
          : undefined;
      const client = await workerDeck();
      const session = agentSession(await client.listSessions(), id, engine);
      reply = prepareInteractiveReply(chat, interactive, asset, deliveryId);
      const current = sameInteractiveSession(session, reply.session);
      if (!current && session?.id === reply.session.sessionId)
        throw new Error("Контекст карточки изменился. Продолжите обсуждение текстом.");
      if (session && session.status !== "idle" && session.status !== "parked")
        throw new Error("Дождитесь завершения активного запроса Codex.");
      if (session)
        expectedSession = { sessionId: session.id, conversation: session.conversation ?? 1 };
      if (!current) reply.agentText += `\n\n${reply.recoveredContext}`;
      if (reply.document !== undefined && reply.entry) {
        await applyStyleDocument(
          project.folder,
          interactive.messageId,
          reply.document,
          JSON.stringify(interactive.values),
          asset ? await libraryMaterialCopy(project.folder, asset) : undefined,
        );
        const messages = chat.messages.slice();
        messages[reply.index] = reply.entry;
        await persistChat(id, engine, { ...chat, messages }, { durable: true });
        chat.messages = messages;
        trackChangedMessages(chat, [reply.index]);
        unlock();
        return chat;
      }
      text = reply.text;
    }
    if (options.messageId) {
      if (interactive && hasCanceledInteractiveReply(chat, options.messageId))
        throw new Error("Поручение отменено.");
      if (acceptedCompaction(chat, options.messageId))
        throw new Error("Идентификатор сообщения уже использован для другого запроса.");
      const existing = chat.messages.find((entry) => entry.id === options.messageId);
      if (existing) {
        if (!("role" in existing) || existing.role !== "author" || existing.text !== text)
          throw new Error("Идентификатор сообщения уже использован для другого запроса.");
        unlock();
        return chat;
      }
    }
    if (options.files?.length)
      attachments = await saveChatAttachments(conversationDirectory(id, engine), options.files);
  } catch (error) {
    unlock();
    throw error;
  }
  const turn = randomUUID();
  const author = {
    id: options.messageId ?? randomUUID(),
    role: "author" as const,
    turn,
    createdAt: Date.now(),
    text,
    attachments,
  };
  const messages = [...chat.messages, author];
  if (reply?.entry) messages[reply.index] = reply.entry;
  try {
    await persistChat(
      id,
      engine,
      { ...chat, issue: undefined, exportId: undefined, messages },
      { pendingTurn: turn, durable: Boolean(reply) },
    );
  } catch (error) {
    unlock();
    throw error;
  }
  chat.running = true;
  chat.issue = undefined;
  chat.exportId = undefined;
  const previousLength = chat.messages.length;
  chat.messages = messages;
  if (reply?.entry) trackChangedMessages(chat, [reply.index]);
  trackAppendedMessages(chat, previousLength);
  chats.set(key(id, engine), chat);
  const operationLog = log.child({ projectId: id, engine });
  operationLog.info(
    {
      operation: options.operation ?? (options.render ? "narrate-and-export" : "edit"),
      publish: Boolean(options.publish),
    },
    "turn.started",
  );
  const started = performance.now();
  void (async () => {
    try {
      await runAgent(
        id,
        engine,
        turn,
        project.folder,
        chat,
        reply?.agentText ?? text,
        options,
        expectedSession,
      );
      operationLog.info({ durationMs: Math.round(performance.now() - started) }, "turn.completed");
    } catch (error) {
      chat.issue = error instanceof Error ? error.message : "Сбой агента.";
      operationLog.warn(
        { durationMs: Math.round(performance.now() - started), errorType: errorKind(error) },
        "turn.failed",
      );
    } finally {
      chat.permission = undefined;
      controls.releaseRequest(chat)?.handle.detach();
      await persistChat(id, engine, chat).catch((error: unknown) => {
        operationLog.error({ errorType: errorKind(error) }, "chat.persist_failed");
      });
      chat.running = false;
      unlock();
      resumeInteractiveQueue(id, engine, chat);
    }
  })();
  return chat;
}

export function decidePermission(id: string, engine: Engine, permission: string, allow: boolean) {
  return controls.decidePermission(chats.get(key(id, engine)), permission, allow);
}

export async function answerQuestion(
  id: string,
  engine: Engine,
  requestId: string,
  answers?: string[][],
) {
  return controls.answerQuestion(chats.get(key(id, engine)), requestId, answers);
}

export async function clearChatContext(id: string, engine: Engine) {
  const unlock = tryLockProject(id);
  if (!unlock) throw new Error("Дождитесь завершения активного запроса.");
  try {
    if (engine !== "codex") throw new Error("Этот агент не поддерживает очистку контекста.");
    const client = await workerDeck();
    const { profile } = await client.getProfile(engine);
    if (profile.capabilities?.clearContext !== true)
      throw new Error("Этот агент не поддерживает очистку контекста.");
    const chat = await readChat(id, engine);
    if (chat.running) throw new Error("Дождитесь завершения активного запроса.");
    const previous = agentSession(await client.listSessions(), id, engine);
    if (!previous) throw new Error("В этом варианте ещё нет контекста Codex.");
    const session = await clearCodexContext(client, previous);
    chat.contextUsage = contextReading(session.contextUsage, session.model);
    return chat;
  } finally {
    unlock();
  }
}

export async function compactChatContext(
  id: string,
  engine: Engine,
  messageId: string = randomUUID(),
) {
  const chat = await readChat(id, engine);
  return compactContext(chat, id, engine, messageId, () =>
    resumeInteractiveQueue(id, engine, chat),
  );
}

export function interruptChat(id: string, engine: Engine) {
  return controls.interruptChat(chats.get(key(id, engine)));
}

export async function undoTurn(id: string, engine: Engine, turn: string, force: boolean) {
  const project = findProject(id);
  if (!project) throw new Error("Откройте проект заново.");
  const unlock = tryLockProject(id);
  if (!unlock) throw new Error("Дождитесь завершения активной правки.");
  try {
    const chat = await readChat(id, engine);
    if (chat.running) throw new Error("Дождитесь завершения активного запроса.");
    if (chat.undo !== turn) throw new Error("Эта правка уже отменена или появилась более новая.");
    const { conflicts, savingAt, savedAt } = await restoreTurnEdit(
      project.folder,
      conversationDirectory(id, engine),
      { engine, id: turn },
      force,
    );
    if (conflicts.length) return { conflicts };
    chat.undo = undefined;
    chat.exportId = undefined;
    chat.reload = randomUUID();
    chats.set(key(id, engine), chat);
    await persistChat(id, engine, chat);
    return { project: await openSavedProject(project.folder, "undo", savingAt, savedAt) };
  } finally {
    unlock();
  }
}
