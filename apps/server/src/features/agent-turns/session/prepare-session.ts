import type { InteractiveSession } from "@bestgen/interactive-chat/message";
import { prepareCodexWorkspace, workerDeck } from "@bestgen/workerdeck";
import { chatFileKind } from "@bestgen/workerdeck/attachments";
import type { ChatState } from "@bestgen/workerdeck/chat";
import { codexCatalog, sessionModel } from "./codex-catalog";
import { agentSession, contextReading, sameInteractiveSession, type Engine } from "./chat-session";

export async function prepareSession(
  id: string,
  engine: Engine,
  workspace: string,
  chat: ChatState,
  options: { model?: string; reasoningEffort?: string | null; files?: File[] },
  expectedSession?: InteractiveSession | null,
) {
  if (engine === "codex") await prepareCodexWorkspace(workspace);
  const client = await workerDeck();
  const sessions = await client.listSessions();
  const previous = agentSession(sessions, id, engine);
  if (
    (expectedSession === null && previous) ||
    (expectedSession && !sameInteractiveSession(previous, expectedSession))
  )
    throw new Error("Контекст карточки изменился до отправки. Продолжите обсуждение текстом.");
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
  return { client, session, previous, chosenModel, model, reasoningEffort, attachmentIds };
}
