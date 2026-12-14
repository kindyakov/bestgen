import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { locateEditableScene } from "@bestgen/hyperframes/editing";
import { agentWorkspace } from "@bestgen/workerdeck";
import { codexQuestion, isCodexQuestion } from "@bestgen/workerdeck/codex-interactions";
import type { ChatOperation, ChatQuestion, ChatState as Chat } from "@bestgen/workerdeck/chat";
import { steerCodex } from "@bestgen/workerdeck/steer";
import { errorKind, logger } from "@bestgen/logging";
import { describeExport, startExport } from "../../exports/export.service";
import { compositionSnapshot, renderSnapshot } from "../../compositions/composition-revisions";
import { kind, libraryFolder, putMaterial } from "../../library/library.service";
import { createNarration } from "../../narration/jobs/lifecycle";
import { projectPath } from "../../projects/project-files";
import { openProject, openSavedProject } from "../../projects/project.service";
import { turnTranscript } from "./turn-transcript";
import { trackAppendedMessages } from "../history/chat-history";
import { chatMessageWriter, conversationDirectory } from "../history/chat-storage";
import { startAgentVoice } from "../narration/bridge";
import { startAgentUi } from "../interactive/publication/agent-ui";
import {
  finishInteractiveSteering,
  startInteractiveSteering,
} from "../interactive/replies/delivery";
import type { InteractivePromptDelivery } from "../interactive/replies/reply-receipt";
import { startAgentMotion } from "../motion/agent-motion";
import { applyCodexSettings } from "../session/codex-catalog";
import { prepareSession } from "../session/prepare-session";
import { contextReading, sameInteractiveSession, type Engine } from "../session/chat-session";
import { beginTurnEdit } from "../edits/turn-edit";
import { attachRequest, finishRemoteWork, updateQuestion, turnIdleMs } from "./request-control";
import { turnPrompt } from "./turn-prompt";

type Publish = {
  folder: string;
  collectionId: string;
  file: string;
  kind: string;
  replaceId?: string;
};
export type SendOptions = {
  messageId?: string;
  operation?: ChatOperation;
  scene?: { id: string; revision: string };
  render?: boolean;
  duration?: number;
  publish?: Publish;
  model?: string;
  reasoningEffort?: string | null;
  files?: File[];
};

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

export async function runAgent(
  id: string,
  engine: Engine,
  turn: string,
  folder: string,
  chat: Chat,
  text: string,
  options: SendOptions,
  delivery?: InteractivePromptDelivery,
) {
  const workspace = agentWorkspace(id, engine);
  const operation = options.operation ?? (options.render ? "narrate-and-export" : "edit");
  const narrate = operation === "narrate" || operation === "narrate-and-export";
  const exportVideo = operation === "export" || operation === "narrate-and-export";
  const voiceEnabled = operation === "edit" && !options.scene;
  const edit = await beginTurnEdit(folder, workspace, voiceEnabled);
  const { originalHtml, narrationDraft } = edit;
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
  await edit.prepareWorkspace();
  const { client, session, previous, chosenModel, model, reasoningEffort, attachmentIds } =
    await prepareSession(id, engine, workspace, chat, options, delivery?.expectedSession);
  const sessionIdentity = { sessionId: session.id, conversation: session.conversation ?? 1 };
  const publicationReady = delivery && Promise.withResolvers<boolean>();
  const editIdentity = { engine, id: turn };
  const voice = voiceEnabled
    ? await startAgentVoice(workspace, turn, undefined, folder, {
        ...narrationDraft,
        turn: editIdentity,
      })
    : undefined;
  const motion =
    operation === "edit" || narrate
      ? await startAgentMotion(workspace, turn, options.scene?.id).catch(async (error: unknown) => {
          await voice?.close();
          throw error;
        })
      : undefined;
  const ui =
    engine === "codex" && operation === "edit" && !options.scene
      ? await startAgentUi(
          workspace,
          turn,
          sessionIdentity,
          chat,
          conversationDirectory(id, engine),
          chatMessageWriter(id, engine, chat),
          publicationReady?.promise,
        ).catch(async (error: unknown) => {
          await Promise.all([voice?.close(), motion?.close()]);
          throw error;
        })
      : undefined;
  log.info({ projectId: id, engine, turnId: turn, resumed: Boolean(previous) }, "turn.attached");
  const publication = new AbortController();
  const transcript = turnTranscript(chat, engine, turn);
  const questions =
    engine === "codex"
      ? {
          client,
          sessionId: session.id,
          pending: new Map<string, ChatQuestion>(),
          answering: new Set<string>(),
        }
      : undefined;
  const stop = () => {
    publication.abort(new Error("Запрос остановлен. Правки в проект не применены."));
    voice?.cancel();
    ui?.cancel();
    void finishInteractiveSteering(chat);
  };

  let acceptance: Promise<void> | undefined;
  await new Promise<void>((resolve, reject) => {
    // A restored WorkerDeck runner can reuse sequence numbers from the previous process.
    const handle = client.attach(session.id, { afterSeq: 0, reconnect: true });
    const request = attachRequest(chat, handle, questions, stop);
    let sentAt: number | undefined;
    let clientId: string | undefined;
    let attaching = false;
    let connected = false;
    let latestAttachment:
      { session: Parameters<typeof sameInteractiveSession>[0]; steerOnly?: boolean } | undefined;
    let deliveryProblem: string | undefined;
    let acknowledgement: ReturnType<typeof setTimeout> | undefined;
    let earlyResult: { error?: Error } | undefined;
    let completed = false;
    const timeout = setTimeout(() => {
      finish(
        new Error(
          sentAt === undefined
            ? "Не удалось подключиться к агенту за 12 минут. Запрос не отправлен."
            : "От агента не было новых событий 12 минут. Запрос остановлен, правки в проект не применены.",
        ),
      );
      if (sentAt !== undefined && !request.interrupted) {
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
      clearTimeout(acknowledgement);
      if (error) reject(error);
      else resolve();
    };
    const prompt = turnPrompt({
      originalHtml,
      scene,
      operation,
      narrate,
      exportVideo,
      voice,
      motion,
      ui,
      options,
      text,
    });
    handle.on("protocolError", (message) => {
      if (delivery && clientId && !acceptance) {
        deliveryProblem = message;
        return;
      }
      finish(new Error(message));
    });
    handle.on("connectionChange", (state) => {
      connected = state;
      if (!state) latestAttachment = undefined;
    });
    handle.on("promptAccepted", (acceptedId) => {
      if (!delivery || clientId !== acceptedId || acceptance) return;
      clearTimeout(acknowledgement);
      acceptance = delivery.accept(sessionIdentity);
      void acceptance.then(
        () => publicationReady?.resolve(true),
        () => publicationReady?.resolve(false),
      );
      void acceptance.catch((error: unknown) =>
        finish(error instanceof Error ? error : new Error("Не удалось сохранить ответ автора.")),
      );
      if (earlyResult) finish(earlyResult.error);
    });
    handle.on("undeliveredPrompt", (result) => {
      if (delivery && result.clientId === clientId && !result.uncertain) delivery.refused();
      finish(new Error(deliveryProblem ?? "WorkerDeck не подтвердил отправку сообщения."));
    });
    handle.on("event", (event) => {
      if (completed || sentAt === undefined || event.ts < sentAt) return;
      if (
        turnActivity.has(event.type) &&
        !("replay" in event && event.replay) &&
        !request.interrupted
      ) {
        timeout.refresh();
      }
      if (event.type === "context_usage") {
        const usage = contextReading(event.usage, chosenModel ?? session.model);
        if (usage) chat.contextUsage = usage;
      }
      transcript.observe(event, request.interrupted);
      if (event.type === "permission_requested") {
        if (questions && isCodexQuestion(event)) {
          if (!event.byPolicy && !request.interrupted) {
            const question = codexQuestion(event);
            if (question) {
              questions.pending.set(question.id, question);
              updateQuestion(chat, questions);
            } else {
              handle.deny(
                event.request.id,
                "Не удалось показать уточнение Codex. Задайте различимые вопросы.",
              );
            }
          }
        } else {
          chat.permission = {
            id: event.request.id,
            name: event.request.displayName ?? event.request.toolName,
            description: event.request.description ?? event.request.decisionReason,
          };
        }
      }
      if (event.type === "permission_resolved") {
        if (chat.permission?.id === event.requestId) chat.permission = undefined;
        if (questions) updateQuestion(chat, questions, event.requestId);
      }
      if (event.type === "session_error") finish(new Error(event.message));
      if (event.type === "session_closed") finish(new Error("WorkerDeck завершил сеанс."));
      if (event.type === "turn_result") {
        if (request.interrupted) {
          finish(new Error("Запрос остановлен. Правки в проект не применены."));
          return;
        }
        const error = event.isError
          ? new Error(
              event.errors?.join("\n") || event.result || "Агент завершил запрос с ошибкой.",
            )
          : undefined;
        if (delivery && !acceptance) earlyResult = { error };
        else finish(error);
      }
    });
    handle.on("attached", async (frame) => {
      latestAttachment = frame;
      const { session: attached } = frame;
      // A restored WorkerDeck session can open its socket before it accepts commands.
      if (completed || attaching || sentAt !== undefined) return;
      if (delivery && !sameInteractiveSession(attached, sessionIdentity)) {
        finish(
          new Error("Контекст карточки изменился до отправки. Продолжите обсуждение текстом."),
        );
        return;
      }
      attaching = true;
      try {
        await delivery?.start();
        if (completed || request.interrupted || !connected) {
          delivery?.refused();
          finish(new Error("WorkerDeck отключился до отправки сообщения."));
          return;
        }
        if (
          delivery &&
          (!sameInteractiveSession(latestAttachment?.session, sessionIdentity) ||
            (handle.conversation ?? 1) !== sessionIdentity.conversation)
        ) {
          delivery.refused();
          finish(
            new Error("Контекст карточки изменился до отправки. Продолжите обсуждение текстом."),
          );
          return;
        }
        if (engine === "codex" && previous) {
          applyCodexSettings(handle, model, reasoningEffort);
        }
        sentAt = Date.now();
        timeout.refresh();
        clientId = handle.send(prompt, attachmentIds);
        if (delivery)
          acknowledgement = setTimeout(
            () =>
              finish(new Error(deliveryProblem ?? "WorkerDeck не подтвердил отправку сообщения.")),
            5000,
          );
        if (engine === "codex") {
          startInteractiveSteering(chat, {
            id: turn,
            session: sessionIdentity,
            steer: latestAttachment?.steerOnly
              ? (id, text) => steerCodex(handle, sessionIdentity.conversation, id, text)
              : undefined,
          });
        }
        chat.canInterrupt = true;
      } catch (error) {
        finish(error instanceof Error ? error : new Error("Не удалось отправить поручение."));
      }
    });
  }).finally(async () => {
    transcript.finish();
    finishRemoteWork(chat);
    await finishInteractiveSteering(chat);
    if (questions) {
      questions.pending.clear();
      updateQuestion(chat, questions);
    }
    if (!acceptance) publicationReady?.resolve(false);
    await Promise.all([acceptance, voice?.close(), motion?.close(), ui?.close()]);
  });

  publication.signal.throwIfAborted();
  if (narrate) {
    const changes = await narrationDraft.changes();
    await createNarration(workspace, options.duration, publication.signal, {
      variantFolder: folder,
      ...narrationDraft,
      changes,
      preconditions: narrationDraft.preconditions(changes),
      turn: editIdentity,
    });
  }
  const { changed, savingAt, savedAt } = await edit.publish({
    projectId: id,
    turn: editIdentity,
    scene,
    signal: publication.signal,
  });
  chat.canInterrupt = false;
  if (changed) {
    chat.undo = turn;
    chat.reload = turn;
  }

  const project = changed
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
    const source = renderSnapshot(id, project.revision);
    if (!source) throw new Error("Не удалось зафиксировать входы для экспорта.");
    chat.exportId = describeExport(startExport(id, project.revision, project.name, source)).id;
  }
}
