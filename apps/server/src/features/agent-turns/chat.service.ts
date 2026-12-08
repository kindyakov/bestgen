import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  agentWorkspace,
  prepareCodexWorkspace,
  stateDirectory,
  workerDeck,
} from "@bestgen/workerdeck";
import type { ChatOperation, ChatState } from "@bestgen/workerdeck/chat";
import { chatFileKind, chatFileTypes } from "@bestgen/workerdeck/attachments";
import { errorKind, logger } from "@bestgen/logging";
import { describeExport, findExport, startExport } from "../exports/export.service";
import { compositionSnapshot, publishComposition } from "../compositions/composition-revisions";
import { kind, libraryFolder, putMaterial } from "../library/library.service";
import { createNarration } from "../narration/narration.service";
import { projectPath, writeProjectFile } from "../projects/project-files";
import { findProject, openProject } from "../projects/project.service";
import { assistantStream } from "./assistant-stream";
import {
  applyFiles,
  changedFiles,
  collectFiles,
  prepareAgentWorkspace,
  type TurnFile,
} from "./turn-files";

export type Engine = "codex" | "claude";
type Client = Awaited<ReturnType<typeof workerDeck>>;
type AgentHandle = ReturnType<Client["attach"]>;
type Chat = ChatState;
type Publish = {
  folder: string;
  collectionId: string;
  file: string;
  kind: string;
  replaceId?: string;
};
export type SendOptions = {
  operation?: ChatOperation;
  render?: boolean;
  duration?: number;
  publish?: Publish;
  model?: string;
  files?: File[];
};

const chats = new Map<string, Chat>();
const projectLocks = new Set<string>();
const handles = new Map<string, AgentHandle>();
const interruptions = new Set<string>();
const log = logger("agent-turns");
const key = (id: string, engine: Engine) => `${id}-${engine}`;

export async function chatAgentOptions(id: string, engine: Engine) {
  const client = await workerDeck();
  const workspace = agentWorkspace(id, engine).toLowerCase();
  const [{ profile }, sessions] = await Promise.all([
    client.getProfile(engine),
    client.listSessions(),
  ]);
  const session = sessions.find(
    (row) => row.profile === engine && row.cwd.toLowerCase() === workspace,
  );
  return {
    models: (profile.models ?? []).map(({ value, displayName }) => ({ value, displayName })),
    model: session?.model ?? profile.defaultModel,
    accepts: chatFileTypes.filter((type) =>
      profile.capabilities?.attachments.includes(chatFileKind(type)),
    ),
  };
}

function conversationDirectory(id: string, engine: Engine) {
  return join(stateDirectory, "chats", key(id, engine));
}

async function persist(id: string, engine: Engine, chat: Chat) {
  const directory = conversationDirectory(id, engine);
  if (
    !(await writeProjectFile(
      directory,
      "messages.json",
      JSON.stringify({ messages: chat.messages, undo: chat.undo, exportId: chat.exportId }),
    ))
  ) {
    throw new Error("История чата уже сохраняется.");
  }
}

export async function readChat(id: string, engine: Engine): Promise<Chat> {
  const identity = key(id, engine);
  const active = chats.get(identity);
  if (active) return active;
  const serialized = await readFile(
    join(conversationDirectory(id, engine), "messages.json"),
    "utf8",
  ).catch((error) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  const stored = serialized ? JSON.parse(serialized) : {};
  return {
    messages: stored.messages ?? [],
    undo: stored.undo,
    exportId: stored.exportId && findExport(stored.exportId) ? stored.exportId : undefined,
    running: false,
  };
}

async function runAgent(
  id: string,
  engine: Engine,
  folder: string,
  chat: Chat,
  text: string,
  options: SendOptions,
) {
  const workspace = agentWorkspace(id, engine);
  const operation = options.operation ?? (options.render ? "narrate-and-export" : "edit");
  const narrate = operation === "narrate" || operation === "narrate-and-export";
  const exportVideo = operation === "export" || operation === "narrate-and-export";
  const before = await collectFiles(folder);
  if ((await prepareAgentWorkspace(workspace, before)).length)
    throw new Error("Рабочая папка агента изменилась во время подготовки.");
  if (engine === "codex") await prepareCodexWorkspace(workspace);
  const client = await workerDeck();
  const sessions = await client.listSessions();
  const previous = sessions.find(
    (session) =>
      session.profile === engine && session.cwd.toLowerCase() === workspace.toLowerCase(),
  );
  const settings =
    options.model || options.files?.length ? (await client.getProfile(engine)).profile : undefined;
  if (options.model) {
    if (!settings?.models?.some(({ value }) => value === options.model))
      throw new Error("Выбранная модель недоступна для этого агента.");
    if (previous && options.model !== previous.model)
      await client.updateSessionSettings(previous.id, { model: options.model });
  }
  if (
    options.files?.some(
      (file) => !settings?.capabilities?.attachments.includes(chatFileKind(file.type)),
    )
  )
    throw new Error("Этот агент не поддерживает один из форматов вложений.");
  const session =
    previous ??
    (await client.createSession({
      cwd: workspace,
      profile: engine,
      model: options.model,
      includePartialMessages: true,
    }));
  const attachmentIds: string[] = [];
  for (const file of options.files ?? []) {
    const attachment = await client.uploadAttachment(session.id, {
      name: file.name,
      mediaType: file.type,
      data: file,
    });
    attachmentIds.push(attachment.id);
  }
  const turn = randomUUID();
  log.info({ projectId: id, engine, turnId: turn, resumed: Boolean(previous) }, "turn.attached");
  // A restored WorkerDeck runner can reuse sequence numbers from the previous process.
  const handle = client.attach(session.id, { afterSeq: 0, reconnect: true });
  const identity = key(id, engine);
  handles.set(identity, handle);

  await new Promise<void>((resolve, reject) => {
    let sentAt: number | undefined;
    let completed = false;
    const stream = assistantStream();
    const timeout = setTimeout(
      () => {
        handle.interrupt();
        reject(new Error("Агент не завершил запрос вовремя."));
      },
      12 * 60 * 1000,
    );
    const finish = (error?: Error) => {
      if (completed) return;
      completed = true;
      clearTimeout(timeout);
      if (error) reject(error);
      else resolve();
    };
    const prompt = [
      "Ты работаешь в отдельной копии проекта Bestgen. Меняй файлы только в рабочей папке. index.html — композиция HyperFrames, scenario.md — сценарий, design.md — дизайн, narration.md — текст диктора. Сохраняй текущую структуру и относительные пути. Отвечай по-русски.",
      narrate
        ? `Подготовь композицию по просьбе автора. В narration.md должен быть только текст диктора. На ключевых клипах в index.html задай числовой data-start и data-bestgen-cue с уникальной фразой целиком из текста диктора в том же порядке. Для смены сцен размести соседние клипы вплотную на одной дорожке. Bestgen озвучит итоговый текст и синхронизирует события.${exportVideo ? " Затем Bestgen экспортирует MP4." : ""}${options.duration ? ` Хронометраж ${options.duration} с.` : ""}`
        : null,
      operation === "export"
        ? "Bestgen экспортирует итоговую композицию в MP4 с уже подключённым звуком. Сохрани существующую озвучку. Если автор просит только экспорт, оставь файлы без изменений."
        : null,
      options.publish
        ? `Подготовь материал для библиотеки в файле ${JSON.stringify(options.publish.file)}. Bestgen опубликует материал по явной команде автора после ответа.`
        : null,
      `Запрос автора:\n${text}`,
    ]
      .filter(Boolean)
      .join("\n\n");
    handle.on("protocolError", (message) => finish(new Error(message)));
    handle.on("undeliveredPrompt", () =>
      finish(new Error("WorkerDeck не подтвердил отправку сообщения.")),
    );
    handle.on("event", (event) => {
      if (completed || sentAt === undefined || event.ts < sentAt) return;
      if (event.type === "stream_delta" && !event.parentToolUseId)
        chat.streamingText = stream.push(event.seq, event.event) || undefined;
      if (event.type === "assistant_message" && !event.parentToolUseId && !event.replay) {
        stream.clear();
        chat.streamingText = undefined;
        const content = event.message.content;
        const message =
          typeof content === "string"
            ? content
            : content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
        if (message.trim() && !chat.messages.some(({ id: messageId }) => messageId === event.uuid))
          chat.messages.push({ id: event.uuid, role: "agent", text: message, turn });
        if (Array.isArray(content)) {
          for (const part of content) {
            if (
              part.type !== "tool_use" ||
              typeof part.id !== "string" ||
              typeof part.name !== "string" ||
              chat.messages.some((entry) => entry.id === part.id)
            )
              continue;
            chat.messages.push({ id: part.id, kind: "tool", name: part.name, status: "running" });
          }
        }
      }
      if (event.type === "user_message" && !event.replay && Array.isArray(event.message.content)) {
        for (const part of event.message.content) {
          if (part.type !== "tool_result") continue;
          const tool = chat.messages.find((entry) => entry.id === part.tool_use_id);
          if (tool && "kind" in tool && tool.kind === "tool")
            tool.status = part.is_error ? "failed" : "settled";
        }
      }
      if (event.type === "permission_requested")
        chat.permission = {
          id: event.request.id,
          name: event.request.displayName ?? event.request.toolName,
          description: event.request.description ?? event.request.decisionReason,
        };
      if (event.type === "permission_resolved") chat.permission = undefined;
      if (event.type === "session_error") finish(new Error(event.message));
      if (event.type === "session_closed") finish(new Error("WorkerDeck завершил сеанс."));
      if (event.type === "turn_result") {
        const result = (event.result || chat.streamingText)?.trim();
        if (
          !event.isError &&
          result &&
          !chat.messages.some(
            (message) =>
              "role" in message && message.turn === turn && message.text.trim() === result,
          )
        ) {
          chat.messages.push({ id: `${turn}:result`, role: "agent", text: result, turn });
        }
        chat.messages.push({
          id: `${turn}:summary`,
          kind: "result",
          failed: event.isError || interruptions.has(identity),
          durationMs: event.durationMs,
          totalCostUsd: event.totalCostUsd,
        });
        if (interruptions.has(identity)) {
          finish(new Error("Запрос остановлен. Правки в проект не применены."));
          return;
        }
        finish(
          event.isError
            ? new Error(
                event.errors?.join("\n") || event.result || "Агент завершил запрос с ошибкой.",
              )
            : undefined,
        );
      }
    });
    handle.on("attached", () => {
      // A restored WorkerDeck session can open its socket before it accepts commands.
      if (sentAt !== undefined) return;
      sentAt = Date.now();
      handle.send(prompt, attachmentIds);
      chat.canInterrupt = true;
    });
  }).finally(() => {
    chat.canInterrupt = false;
    chat.streamingText = undefined;
    for (const entry of chat.messages) {
      if ("kind" in entry && entry.kind === "tool" && entry.status === "running")
        entry.status = "failed";
    }
  });

  if (narrate) await createNarration(workspace, options.duration);
  const changes = changedFiles(before, await collectFiles(workspace));
  if (changes.length) {
    if (changes.some((entry) => entry.path === "index.html" && entry.after === null))
      throw new Error("Агент удалил index.html. Правки в проект не применены.");
    await publishComposition(id, workspace);
    const directory = conversationDirectory(id, engine);
    await mkdir(join(directory, "turns"), { recursive: true });
    if (!(await writeProjectFile(directory, `turns/${turn}.json`, JSON.stringify(changes))))
      throw new Error("Не удалось подготовить отмену правки.");
  }
  const conflicts = await applyFiles(folder, changes, "apply");
  if (conflicts.length)
    throw new Error(
      `Проект менялся во время запроса: ${conflicts.join(", ")}. Повторите команду, чтобы агент увидел актуальные файлы.`,
    );
  if (changes.length) {
    chat.undo = turn;
    chat.reload = turn;
  }

  const project = await openProject(folder);
  if (options.publish) {
    const library = await libraryFolder(options.publish.folder);
    if (library === folder) throw new Error("Библиотека должна находиться отдельно от проекта.");
    const asset = projectPath(workspace, options.publish.file);
    const bytes = await readFile(asset);
    await putMaterial(
      library,
      options.publish.collectionId,
      options.publish.file.split(/[\\/]/).at(-1) ?? "material",
      kind.parse(options.publish.kind),
      bytes,
      options.publish.replaceId,
    );
    chat.messages.push({
      id: randomUUID(),
      role: "agent",
      text: "Материал сохранён в коллекции библиотеки.",
      turn,
    });
  }
  if (exportVideo) {
    const source = compositionSnapshot(id, project.revision);
    if (!source) throw new Error("Не удалось зафиксировать входы для экспорта.");
    chat.exportId = describeExport(startExport(id, project.revision, project.name, source)).id;
  }
}

export async function sendChat(id: string, engine: Engine, text: string, options: SendOptions) {
  const project = findProject(id);
  if (!project) throw new Error("Откройте проект заново.");
  if (projectLocks.has(id)) throw new Error("Предыдущая правка проекта ещё выполняется.");
  projectLocks.add(id);
  let chat: Chat;
  try {
    chat = await readChat(id, engine);
  } catch (error) {
    projectLocks.delete(id);
    throw error;
  }
  chat.running = true;
  chat.issue = undefined;
  chat.exportId = undefined;
  chat.messages.push({
    id: randomUUID(),
    role: "author",
    text,
    attachmentNames: options.files?.map((file) => file.name),
  });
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
      await persist(id, engine, chat);
      await runAgent(id, engine, project.folder, chat, text, options);
      operationLog.info({ durationMs: Math.round(performance.now() - started) }, "turn.completed");
    } catch (error) {
      chat.issue = error instanceof Error ? error.message : "Сбой агента.";
      operationLog.warn(
        { durationMs: Math.round(performance.now() - started), errorType: errorKind(error) },
        "turn.failed",
      );
    } finally {
      chat.running = false;
      chat.permission = undefined;
      const identity = key(id, engine);
      handles.get(identity)?.detach();
      handles.delete(identity);
      interruptions.delete(identity);
      projectLocks.delete(id);
      await persist(id, engine, chat).catch((error: unknown) => {
        operationLog.error({ errorType: errorKind(error) }, "chat.persist_failed");
      });
    }
  })();
  return chat;
}

export function decidePermission(id: string, engine: Engine, permission: string, allow: boolean) {
  const identity = key(id, engine);
  const chat = chats.get(identity);
  const handle = handles.get(identity);
  if (!chat?.permission || chat.permission.id !== permission || !handle)
    throw new Error("Запрос разрешения уже завершён.");
  if (allow) handle.approve(permission);
  else handle.deny(permission, "Автор отклонил действие.");
}

export function interruptChat(id: string, engine: Engine) {
  const identity = key(id, engine);
  const chat = chats.get(identity);
  const handle = handles.get(identity);
  if (!chat?.canInterrupt || !handle) throw new Error("Агент уже завершил выполнение.");
  interruptions.add(identity);
  chat.canInterrupt = false;
  handle.interrupt();
}

export async function undoTurn(id: string, engine: Engine, turn: string, force: boolean) {
  const project = findProject(id);
  if (!project) throw new Error("Откройте проект заново.");
  if (projectLocks.has(id)) throw new Error("Дождитесь завершения активной правки.");
  projectLocks.add(id);
  try {
    const chat = await readChat(id, engine);
    if (chat.undo !== turn) throw new Error("Эта правка уже отменена или появилась более новая.");
    const entries = JSON.parse(
      await readFile(join(conversationDirectory(id, engine), "turns", `${turn}.json`), "utf8"),
    ) as TurnFile[];
    const conflicts = await applyFiles(project.folder, entries, "undo", force);
    if (conflicts.length) return { conflicts };
    chat.undo = undefined;
    chat.exportId = undefined;
    chat.reload = randomUUID();
    chats.set(key(id, engine), chat);
    await persist(id, engine, chat);
    return { project: await openProject(project.folder) };
  } finally {
    projectLocks.delete(id);
  }
}
