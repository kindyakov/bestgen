import { workerDeck } from "@bestgen/workerdeck";
import type { ChatState } from "@bestgen/workerdeck/chat";
import type { InteractiveRequest } from "@bestgen/interactive-chat/message";
import { applyStyleDocument } from "../../../video-brief/style-application";
import type { SaveChatMessages } from "../../history/chat-storage";
import { agentSession, sameInteractiveSession } from "../../session/chat-session";
import { interactiveReplyMaterial, libraryMaterialCopy } from "../media/materials";
import { prepareInteractiveReply } from "./reply";

export async function beginIdleInteractiveReply(
  id: string,
  folder: string,
  chat: ChatState,
  request: InteractiveRequest,
  save: SaveChatMessages,
  deliveryId?: string,
) {
  const asset = await interactiveReplyMaterial(folder, request);
  const client = await workerDeck();
  const session = agentSession(await client.listSessions(), id, "codex");
  const reply = prepareInteractiveReply(chat, request, asset, deliveryId);
  const current = sameInteractiveSession(session, reply.session);
  if (!current && session?.id === reply.session.sessionId)
    throw new Error("Контекст карточки изменился. Продолжите обсуждение текстом.");
  if (session && session.status !== "idle" && session.status !== "parked")
    throw new Error("Дождитесь завершения активного запроса Codex.");
  if (reply.document !== undefined && reply.entry) {
    const { entry, index } = reply;
    await applyStyleDocument(
      folder,
      request.messageId,
      reply.document,
      JSON.stringify(request.values),
      asset ? await libraryMaterialCopy(folder, asset) : undefined,
    );
    await save(() => ({ replace: { index, entry } }));
    return { applied: true } as const;
  }
  if (!current) reply.agentText += `\n\n${reply.recoveredContext}`;
  const expectedSession = session
    ? { sessionId: session.id, conversation: session.conversation ?? 1 }
    : null;
  return { applied: false, reply, expectedSession } as const;
}
