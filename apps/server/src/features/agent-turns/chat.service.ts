import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isSceneOnlyEdit, locateEditableScene } from "@bestgen/hyperframes/editing";
import {
  agentWorkspace,
  prepareCodexWorkspace,
  stateDirectory,
  workerDeck,
} from "@bestgen/workerdeck";
import type {
  ChatAttachment,
  ChatContextUsage,
  ChatOperation,
  ChatState,
} from "@bestgen/workerdeck/chat";
import { recordToolCalls, recordToolResults } from "./tool-activity";
import { chatFileKind, chatFileTypes } from "@bestgen/workerdeck/attachments";
import { errorKind, logger } from "@bestgen/logging";
import { describeExport, findExport, startExport } from "../exports/export.service";
import { compositionSnapshot, publishComposition } from "../compositions/composition-revisions";
import { kind, libraryFolder, putMaterial } from "../library/library.service";
import { clearPendingNarration } from "../narration/persistence/pending";
import { digest } from "../narration/persistence/digests";
import { createNarration } from "../narration/jobs/lifecycle";
import { projectPath, writeProjectFile } from "../projects/project-files";
import {
  findProject,
  openProject,
  openSavedProject,
  tryLockProject,
} from "../projects/project.service";
import { briefFiles } from "../video-brief/brief.service";
import { assistantStream } from "./assistant-stream";
import { trackAppendedMessages, trackChangedMessages } from "./chat-history";
import { readChatImage, saveChatAttachments } from "./chat-images";
import { startAgentVoice } from "./agent-voice";
import { startAgentMotion } from "./agent-motion";
import { chatSkills } from "./chat-skills";
import { codexCatalog, sessionModel, applyCodexSettings } from "./codex-catalog";
import {
  applyFiles,
  changedFiles,
  collectFiles,
  filePrecondition,
  narrationTurnPaths,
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
  scene?: { id: string; revision: string };
  render?: boolean;
  duration?: number;
  publish?: Publish;
  model?: string;
  reasoningEffort?: string | null;
  files?: File[];
};

const chats = new Map<string, Chat>();
const handles = new Map<string, AgentHandle>();
const interruptions = new Set<string>();
const narrationCancellations = new Map<string, { stop: () => void; local?: true }>();
const turnIdleMs = 12 * 60 * 1000;
const turnActivity = new Set([
  "assistant_message",
  "user_message",
  "stream_delta",
  "tool_output",
  "execution_dispatched",
  "execution_result",
  "execution_failed",
  "file_produced",
  "context_compacted",
  "context_usage",
  "checklist",
  "status_label",
  "permission_requested",
  "permission_resolved",
]);
const log = logger("agent-turns");
const key = (id: string, engine: Engine) => `${id}-${engine}`;

function contextReading(usage: Omit<ChatContextUsage, "model"> | undefined, model?: string) {
  if (!usage) return undefined;
  const { totalTokens, maxTokens } = usage;
  if (
    !Number.isSafeInteger(totalTokens) ||
    totalTokens < 0 ||
    !Number.isSafeInteger(maxTokens) ||
    maxTokens <= 0
  )
    return undefined;
  return { totalTokens, maxTokens, model };
}

export async function chatAgentOptions(id: string, engine: Engine, folder: string) {
  const client = await workerDeck();
  const workspace = agentWorkspace(id, engine).toLowerCase();
  const [{ profile }, sessions, skills, catalog] = await Promise.all([
    client.getProfile(engine),
    client.listSessions(),
    chatSkills(folder, engine),
    engine === "codex" ? codexCatalog() : undefined,
  ]);
  const session = sessions.find(
    (row) => row.profile === engine && row.cwd.toLowerCase() === workspace,
  );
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
    reasoningEffort: session?.effort ?? undefined,
    reasoningEfforts: profile.capabilities?.reasoningEfforts ?? [],
    skills,
    accepts: chatFileTypes.filter((type) =>
      profile.capabilities?.attachments.includes(chatFileKind(type)),
    ),
  };
}

function conversationDirectory(id: string, engine: Engine) {
  return join(stateDirectory, "chats", key(id, engine));
}

export function chatImage(id: string, engine: Engine, imageId: string) {
  return readChatImage(conversationDirectory(id, engine), imageId);
}

export async function persistChat(id: string, engine: Engine, chat: Chat) {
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
  const loaded = {
    messages: stored.messages ?? [],
    undo: stored.undo,
    exportId: stored.exportId && findExport(stored.exportId) ? stored.exportId : undefined,
    running: false,
  };
  const current = chats.get(identity);
  if (current) return current;
  chats.set(identity, loaded);
  return loaded;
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
  const voiceEnabled = operation === "edit" && !options.scene;
  const before = await collectFiles(folder, voiceEnabled);
  const stagedAudio = new Set<string>();
  const collectChanges = async () =>
    changedFiles(before, await collectFiles(workspace, voiceEnabled), stagedAudio);
  const originalHtml = before.get("index.html")?.bytes.toString("utf8");
  let scene: ReturnType<typeof locateEditableScene>;
  if (options.scene) {
    const snapshot = compositionSnapshot(id, options.scene.revision);
    if (
      !snapshot ||
      originalHtml === undefined ||
      (await readFile(join(snapshot, "index.html"), "utf8")) !== originalHtml
    )
      throw new Error("Композиция изменилась. Выберите сцену заново.");
    scene = locateEditableScene(originalHtml, options.scene.id);
    if (!scene) throw new Error("Не удалось найти выбранную сцену в index.html.");
  }
  if ((await prepareAgentWorkspace(workspace, before)).length)
    throw new Error("Рабочая папка агента изменилась во время подготовки.");
  await clearPendingNarration(workspace);
  if (engine === "codex") await prepareCodexWorkspace(workspace);
  const client = await workerDeck();
  const sessions = await client.listSessions();
  const previous = sessions.find(
    (session) =>
      session.profile === engine && session.cwd.toLowerCase() === workspace.toLowerCase(),
  );
  const settings =
    options.model || options.reasoningEffort || options.files?.length
      ? (await client.getProfile(engine)).profile
      : undefined;
  const catalog = engine === "codex" ? await codexCatalog() : undefined;
  const chosenModel =
    options.model ?? sessionModel(catalog, previous?.model) ?? settings?.defaultModel;
  const modelOptions = (catalog?.models ?? settings?.models)?.find(
    ({ value }) => value === chosenModel,
  );
  if (options.model && !modelOptions)
    throw new Error("Выбранная модель недоступна для этого агента.");
  const efforts = modelOptions?.reasoningEfforts ?? settings?.capabilities?.reasoningEfforts ?? [];
  if (options.reasoningEffort && !efforts.includes(options.reasoningEffort))
    throw new Error("Выбранный уровень мышления недоступен для этой модели.");
  if (
    options.files?.some(
      (file) => !settings?.capabilities?.attachments.includes(chatFileKind(file.type)),
    )
  )
    throw new Error("Этот агент не поддерживает один из форматов вложений.");
  const model =
    chosenModel && chosenModel !== previous?.model && (options.model || catalog)
      ? chosenModel
      : undefined;
  const reasoningEffort =
    options.reasoningEffort === undefined &&
    catalog &&
    previous?.effort &&
    !efforts.includes(previous.effort)
      ? null
      : options.reasoningEffort;
  if (previous) {
    if (model || (reasoningEffort !== undefined && reasoningEffort !== (previous.effort ?? null)))
      await client.updateSessionSettings(previous.id, {
        ...(model && { model }),
        ...(reasoningEffort !== undefined && { reasoningEffort }),
      });
  }
  const session =
    previous ??
    (await client.createSession({
      cwd: workspace,
      profile: engine,
      model: options.model ?? catalog?.defaultModel,
      reasoningEffort: options.reasoningEffort ?? undefined,
      includePartialMessages: true,
    }));
  chat.contextUsage =
    session.model === chosenModel || !chosenModel
      ? contextReading(session.contextUsage, session.model)
      : undefined;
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
  const draft = {
    originalSource: originalHtml ?? "",
    originalTextVersion: digest(before.get(briefFiles.narration)?.bytes.toString("utf8") ?? ""),
    changes: collectChanges,
    stagedAudio,
  };
  const voice = voiceEnabled
    ? await startAgentVoice(workspace, turn, undefined, folder, draft)
    : undefined;
  const motion =
    operation === "edit" || narrate
      ? await startAgentMotion(workspace, turn, options.scene?.id).catch(async (error: unknown) => {
          await voice?.close();
          throw error;
        })
      : undefined;
  log.info({ projectId: id, engine, turnId: turn, resumed: Boolean(previous) }, "turn.attached");
  const identity = key(id, engine);
  const publication = new AbortController();
  const stop = () => {
    publication.abort(new Error("Запрос остановлен. Правки в проект не применены."));
    voice?.cancel();
  };
  narrationCancellations.set(identity, { stop });

  await new Promise<void>((resolve, reject) => {
    // A restored WorkerDeck runner can reuse sequence numbers from the previous process.
    const handle = client.attach(session.id, { afterSeq: 0, reconnect: true });
    handles.set(identity, handle);
    let sentAt: number | undefined;
    let completed = false;
    const stream = assistantStream();
    const timeout = setTimeout(() => {
      finish(
        new Error(
          sentAt === undefined
            ? "Не удалось подключиться к агенту за 12 минут. Запрос не отправлен."
            : "От агента не было новых событий 12 минут. Запрос остановлен, правки в проект не применены.",
        ),
      );
      if (sentAt !== undefined && !interruptions.has(identity)) {
        try {
          handle.interrupt();
        } catch (error) {
          log.warn(
            { projectId: id, engine, turnId: turn, errorType: errorKind(error) },
            "turn.interrupt_failed",
          );
        }
      }
    }, turnIdleMs);
    const finish = (error?: Error) => {
      if (completed) return;
      completed = true;
      clearTimeout(timeout);
      if (error) reject(error);
      else resolve();
    };
    const prompt = [
      "Ты работаешь в отдельной копии проекта Bestgen. Меняй файлы только в рабочей папке. index.html — композиция HyperFrames, scenario.md — сценарий, design.md — дизайн, narration.md — текст диктора. Сохраняй текущую структуру и относительные пути. Отвечай по-русски.",
      "Выполняй только текущую просьбу автора. Сначала опирайся на материалы проекта и локальные инструменты. Используй интернет, включая скачивание пакетов, по явной просьбе автора или когда для задачи действительно нужны сведения или ресурсы, недоступные локально. Открывай браузер по явной просьбе автора или для необходимой визуальной проверки композиции. Для сценария, текста диктора и описания дизайна работай с файлами проекта.",
      scene
        ? `Автор выбрал правку одной сцены ${JSON.stringify(scene.name)}. Она начинается в index.html на строке ${scene.line}${scene.id ? `, id=${JSON.stringify(scene.id)}` : ""}. Изменяй только элемент этой сцены в index.html. Сохрани его тег и идентификаторы. Остальные части HTML и другие файлы должны совпасть с исходными побайтно. Стили и скрипты внутри сцены ограничивай этой сценой. Объясни, если задача требует более широкой правки.`
        : null,
      "Если автор просит только вставить или переставить готовые реплики, измени нужные клипы и проверь локально пути к файлам, тайминги и отсутствие случайных наложений. Bestgen сам обновит предпросмотр после сохранения правки. Для такой задачи запускай браузер, собирай превью или экспортируй ролик только по просьбе автора.",
      "Упоминание @путь указывает на файл проекта относительно его корня. Упоминание $имя указывает на навык, который автор просит использовать. Найди его среди доступных навыков и прочитай соответствующий SKILL.md.",
      "Синтез речи выполняет Bestgen через настроенного провайдера. Доступ к провайдеру и генерацию аудио оставь Bestgen. Готовую запись автора можно подключить по его просьбе.",
      operation === "edit" || narrate
        ? 'Когда создаёшь сцены или субтитры, делай их отдельными редактируемыми клипами внутри корневой композиции. Для каждой сцены используй <div class="clip" id="scene-01" data-bestgen-scene="Название сцены" data-start="0" data-duration="4" data-track-index="0">…</div>. Каждый субтитр размести отдельным <p class="clip" id="caption-01" data-start="0.5" data-duration="2" data-track-index="1">Текст субтитра</p> с обычным редактируемым текстом. Используй уникальные id и числовые тайминги в секундах. Сцены, субтитры и звук держи на разных дорожках, сохраняя дорожки существующих клипов. Если анимируешь Canvas или используешь JavaScript, помещай визуал внутрь клипа сцены, а время анимации вычисляй относительно её data-start. Видимость и длительность клипов должны определяться их HTML-таймингами, чтобы правки в таймлайне меняли результат. Сохраняй структуру существующих сцен при правках, которые их не затрагивают.'
        : null,
      voice?.instructions,
      motion
        ? `Для готовых эффектов Bestgen сначала выполни bun "${motion.helper}" list. Команда показывает ID эффектов и ID сцен. Для применения используй bun "${motion.helper}" apply preset <scene> <effect> [duration] [easing]. ${scene ? "" : `Для перехода: bun "${motion.helper}" apply transition <incomingScene> <outgoingScene> <effect> [duration] [easing]. `}Передавай фактические ID из списка, без угловых скобок. Допустимые кривые linear, smooth, ease-out. Длительность в секундах. Для удаления передай none вместо ID эффекта. Команда меняет index.html рабочей копии. Используй её для встроенных эффектов по просьбе автора.`
        : null,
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
      if (
        turnActivity.has(event.type) &&
        !("replay" in event && event.replay) &&
        !interruptions.has(identity)
      ) {
        timeout.refresh();
      }
      if (event.type === "context_usage") {
        const usage = contextReading(event.usage, chosenModel ?? session.model);
        if (usage) chat.contextUsage = usage;
      }
      if (event.type === "stream_delta" && !event.parentToolUseId)
        chat.streamingText = stream.push(event.seq, event.event) || undefined;
      if (event.type === "assistant_message" && !event.parentToolUseId && !event.replay) {
        const previousLength = chat.messages.length;
        stream.clear();
        chat.streamingText = undefined;
        const content = event.message.content;
        const message =
          typeof content === "string"
            ? content
            : content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
        if (message.trim() && !chat.messages.some(({ id: messageId }) => messageId === event.uuid))
          chat.messages.push({ id: event.uuid, role: "agent", text: message, turn });
        if (Array.isArray(content)) recordToolCalls(chat.messages, content);
        trackAppendedMessages(chat, previousLength);
      }
      if (event.type === "user_message" && !event.replay && Array.isArray(event.message.content)) {
        trackChangedMessages(chat, recordToolResults(chat.messages, event.message.content));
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
        const previousLength = chat.messages.length;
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
        trackAppendedMessages(chat, previousLength);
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
      if (completed || sentAt !== undefined) return;
      if (engine === "codex" && previous) {
        applyCodexSettings(handle, model, reasoningEffort);
      }
      sentAt = Date.now();
      timeout.refresh();
      handle.send(prompt, attachmentIds);
      chat.canInterrupt = true;
    });
  }).finally(async () => {
    narrationCancellations.set(identity, { stop, local: true });
    chat.streamingText = undefined;
    const changed: number[] = [];
    for (const [index, entry] of chat.messages.entries()) {
      if ("kind" in entry && entry.kind === "tool" && entry.status === "running") {
        entry.status = "failed";
        changed.push(index);
      }
    }
    trackChangedMessages(chat, changed);
    await Promise.all([voice?.close(), motion?.close()]);
  });

  publication.signal.throwIfAborted();
  let legacyNarration: string | undefined;
  if (narrate) {
    legacyNarration = await createNarration(workspace, options.duration, publication.signal, {
      variantFolder: folder,
      originalSource: draft.originalSource,
      originalTextVersion: draft.originalTextVersion,
      changes: await collectChanges(),
      onStagedAudio: (file) => stagedAudio.add(file),
    });
  }
  const changes = await collectChanges();
  if (
    scene &&
    originalHtml !== undefined &&
    changes.some(
      (change) =>
        change.path !== "index.html" ||
        change.after === null ||
        !isSceneOnlyEdit(originalHtml, Buffer.from(change.after, "base64").toString("utf8"), scene),
    )
  ) {
    throw new Error("Агент вышел за пределы выбранной сцены. Правка отклонена.");
  }
  if (changes.length) {
    if (changes.some((entry) => entry.path === "index.html" && entry.after === null))
      throw new Error("Агент удалил index.html. Правки в проект не применены.");
    await publishComposition(id, workspace, { validation: true });
    const directory = conversationDirectory(id, engine);
    await mkdir(join(directory, "turns"), { recursive: true });
    if (!(await writeProjectFile(directory, `turns/${turn}.json`, JSON.stringify(changes))))
      throw new Error("Не удалось подготовить отмену правки.");
  }
  const preconditions = stagedAudio.size
    ? [briefFiles.narration, ...narrationTurnPaths]
        .filter(
          (path) =>
            (voiceEnabled || path === briefFiles.narration) &&
            !changes.some((change) => change.path === path),
        )
        .map((path) => filePrecondition(before, path))
    : [];
  const savingAt = performance.now();
  const conflicts = await applyFiles(
    folder,
    [...changes, ...preconditions],
    "apply",
    false,
    publication.signal,
  );
  chat.canInterrupt = false;
  const savedAt = performance.now();
  if (conflicts.length)
    throw new Error(
      `Проект менялся во время запроса: ${conflicts.join(", ")}. Повторите команду, чтобы агент увидел актуальные файлы.`,
    );
  if (legacyNarration) await clearPendingNarration(folder).catch(() => undefined);
  if (changes.length) {
    chat.undo = turn;
    chat.reload = turn;
  }

  const project = changes.length
    ? await openSavedProject(folder, "agent", savingAt, savedAt)
    : await openProject(folder);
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
    const previousLength = chat.messages.length;
    chat.messages.push({
      id: randomUUID(),
      role: "agent",
      text: "Материал сохранён в коллекции библиотеки.",
      turn,
    });
    trackAppendedMessages(chat, previousLength);
  }
  if (exportVideo || voice?.exportRequested?.()) {
    const source = compositionSnapshot(id, project.revision);
    if (!source) throw new Error("Не удалось зафиксировать входы для экспорта.");
    chat.exportId = describeExport(startExport(id, project.revision, project.name, source)).id;
  }
}

export async function sendChat(id: string, engine: Engine, text: string, options: SendOptions) {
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
  try {
    chat = await readChat(id, engine);
    if (options.files?.length)
      attachments = await saveChatAttachments(conversationDirectory(id, engine), options.files);
  } catch (error) {
    unlock();
    throw error;
  }
  chat.running = true;
  chat.issue = undefined;
  chat.exportId = undefined;
  const previousLength = chat.messages.length;
  chat.messages.push({
    id: randomUUID(),
    role: "author",
    text,
    attachments,
  });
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
      await persistChat(id, engine, chat);
      await runAgent(id, engine, project.folder, chat, text, options);
      operationLog.info({ durationMs: Math.round(performance.now() - started) }, "turn.completed");
    } catch (error) {
      chat.issue = error instanceof Error ? error.message : "Сбой агента.";
      operationLog.warn(
        { durationMs: Math.round(performance.now() - started), errorType: errorKind(error) },
        "turn.failed",
      );
    } finally {
      chat.canInterrupt = false;
      chat.permission = undefined;
      const identity = key(id, engine);
      handles.get(identity)?.detach();
      handles.delete(identity);
      interruptions.delete(identity);
      narrationCancellations.delete(identity);
      await persistChat(id, engine, chat).catch((error: unknown) => {
        operationLog.error({ errorType: errorKind(error) }, "chat.persist_failed");
      });
      chat.running = false;
      unlock();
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
  const narration = narrationCancellations.get(identity);
  narration?.stop();
  if (!narration?.local) handle.interrupt();
}

export async function undoTurn(id: string, engine: Engine, turn: string, force: boolean) {
  const project = findProject(id);
  if (!project) throw new Error("Откройте проект заново.");
  const unlock = tryLockProject(id);
  if (!unlock) throw new Error("Дождитесь завершения активной правки.");
  try {
    const chat = await readChat(id, engine);
    if (chat.undo !== turn) throw new Error("Эта правка уже отменена или появилась более новая.");
    const entries = JSON.parse(
      await readFile(join(conversationDirectory(id, engine), "turns", `${turn}.json`), "utf8"),
    ) as TurnFile[];
    const savingAt = performance.now();
    const conflicts = await applyFiles(project.folder, entries, "undo", force);
    const savedAt = performance.now();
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
