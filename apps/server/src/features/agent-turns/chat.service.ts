import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { agentWorkspace, stateDirectory, workerDeck } from "@bestgen/workerdeck";
import { errorKind, logger } from "@bestgen/logging";
import { describeExport, startExport } from "../exports/export.service";
import { compositionSnapshot } from "../compositions/composition-revisions";
import { kind, libraryFolder, putMaterial } from "../library/library.service";
import { createNarratedComposition } from "../narration/narration.service";
import { projectPath, writeProjectFile } from "../projects/project-files";
import { findProject, openProject } from "../projects/project.service";
import {
  applyFiles,
  changedFiles,
  collectFiles,
  prepareAgentWorkspace,
  type TurnFile,
} from "./turn-files";

export type Engine = "codex" | "claude";
type Message = { id: string; role: "author" | "agent"; text: string; turn?: string };
type Client = Awaited<ReturnType<typeof workerDeck>>;
type AgentHandle = ReturnType<Client["attach"]>;
interface Chat {
  messages: Message[];
  running: boolean;
  issue?: string;
  reload?: string;
  exportId?: string;
  permission?: { id: string; name: string; description?: string };
  undo?: string;
}
type Publish = {
  folder: string;
  collectionId: string;
  file: string;
  kind: string;
  replaceId?: string;
};
export type SendOptions = { render?: boolean; duration?: number; publish?: Publish };

const chats = new Map<string, Chat>();
const projectLocks = new Set<string>();
const handles = new Map<string, AgentHandle>();
const log = logger("agent-turns");
const key = (id: string, engine: Engine) => `${id}-${engine}`;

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
    exportId: stored.exportId,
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
  const before = await collectFiles(folder);
  if ((await prepareAgentWorkspace(workspace, before)).length)
    throw new Error("Рабочая папка агента изменилась во время подготовки.");
  const client = await workerDeck();
  const sessions = await client.listSessions();
  const previous = sessions.find(
    (session) =>
      session.profile === engine && session.cwd.toLowerCase() === workspace.toLowerCase(),
  );
  const session = previous ?? (await client.createSession({ cwd: workspace, profile: engine }));
  const turn = randomUUID();
  log.info({ projectId: id, engine, turnId: turn, resumed: Boolean(previous) }, "turn.attached");
  // A restored WorkerDeck runner can reuse sequence numbers from the previous process.
  const handle = client.attach(session.id, { afterSeq: 0, reconnect: true });
  handles.set(key(id, engine), handle);

  await new Promise<void>((resolve, reject) => {
    let sentAt: number | undefined;
    const timeout = setTimeout(
      () => {
        handle.interrupt();
        reject(new Error("Агент не завершил запрос вовремя."));
      },
      12 * 60 * 1000,
    );
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      if (error) reject(error);
      else resolve();
    };
    const prompt = [
      "Ты работаешь в отдельной копии проекта Bestgen. Меняй файлы только в рабочей папке. index.html — композиция HyperFrames, scenario.md — сценарий, design.md — дизайн, narration.md — текст диктора. Сохраняй текущую структуру и относительные пути. Отвечай по-русски.",
      options.render
        ? `Подготовь готовую композицию, а в narration.md запиши только текст диктора. На ключевых клипах в index.html задай числовой data-start и data-bestgen-cue с уникальной фразой целиком из текста диктора в том же порядке. Ставь метку на начало фразы. Для смены сцен размести соседние клипы вплотную на одной дорожке. Bestgen синтезирует запись, расставит события и экспортирует видео.${options.duration ? ` Автор задал хронометраж ${options.duration} с. Напиши текст, который можно естественно произнести за это время.` : ""}`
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
      if (sentAt === undefined || event.ts < sentAt) return;
      if (event.type === "assistant_message" && !event.parentToolUseId && !event.replay) {
        const content = event.message.content;
        const message =
          typeof content === "string"
            ? content
            : content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
        if (message.trim() && !chat.messages.some(({ id: messageId }) => messageId === event.uuid))
          chat.messages.push({ id: event.uuid, role: "agent", text: message, turn });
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
        const result = event.result?.trim();
        if (
          !event.isError &&
          result &&
          !chat.messages.some((message) => message.turn === turn && message.text.trim() === result)
        ) {
          chat.messages.push({ id: `${turn}:result`, role: "agent", text: result, turn });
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
      handle.send(prompt);
    });
  });

  if (options.render) await createNarratedComposition(workspace, options.duration);
  const changes = changedFiles(before, await collectFiles(workspace));
  const conflicts = await applyFiles(folder, changes, "apply");
  if (conflicts.length)
    throw new Error(
      `Проект менялся во время запроса: ${conflicts.join(", ")}. Повторите команду, чтобы агент увидел актуальные файлы.`,
    );
  if (changes.length) {
    const directory = conversationDirectory(id, engine);
    await mkdir(join(directory, "turns"), { recursive: true });
    await writeProjectFile(directory, `turns/${turn}.json`, JSON.stringify(changes));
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
  if (options.render) {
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
  chat.messages.push({ id: randomUUID(), role: "author", text });
  chats.set(key(id, engine), chat);
  const operationLog = log.child({ projectId: id, engine });
  operationLog.info(
    { render: Boolean(options.render), publish: Boolean(options.publish) },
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
