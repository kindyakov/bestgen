import { isCodexSubagentTool, trackCodexSubagents } from "@bestgen/workerdeck/codex-subagents";
import type { ChatState, ChatSubagent } from "@bestgen/workerdeck/chat";
import { trackAppendedMessages, trackChangedMessages } from "../history/chat-history";
import type { Engine } from "../session/chat-session";
import { assistantStream } from "./assistant-stream";
import { recordToolCalls, recordToolResults } from "./tool-activity";

import type { TurnEvent } from "@bestgen/workerdeck/chat";

export function turnTranscript(chat: ChatState, engine: Engine, turn: string) {
  const stream = assistantStream();
  const subagents = engine === "codex" ? trackCodexSubagents(turn, chat.subagents) : undefined;
  function showSubagents(current: ChatSubagent[]) {
    if (current.length) chat.subagents = current;
  }
  function observe(event: TurnEvent, interrupted: boolean) {
    const currentSubagents = subagents?.observe(event);
    if (currentSubagents) showSubagents(currentSubagents);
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
      if (Array.isArray(content)) {
        const tools = subagents
          ? content.filter(
              (part) =>
                part.type !== "tool_use" ||
                typeof part.name !== "string" ||
                !isCodexSubagentTool(part.name),
            )
          : content;
        recordToolCalls(chat.messages, tools);
      }
      trackAppendedMessages(chat, previousLength);
    }
    if (event.type === "user_message" && !event.replay && Array.isArray(event.message.content)) {
      trackChangedMessages(chat, recordToolResults(chat.messages, event.message.content));
    }
    if (event.type === "turn_result") {
      const previousLength = chat.messages.length;
      const result = (event.result || chat.streamingText)?.trim();
      if (
        !event.isError &&
        result &&
        !chat.messages.some(
          (message) =>
            "role" in message &&
            message.role === "agent" &&
            message.turn === turn &&
            message.text.trim() === result,
        )
      ) {
        chat.messages.push({ id: `${turn}:result`, role: "agent", text: result, turn });
      }
      chat.messages.push({
        id: `${turn}:summary`,
        kind: "result",
        failed: event.isError || interrupted,
        durationMs: event.durationMs,
        totalCostUsd: event.totalCostUsd,
      });
      trackAppendedMessages(chat, previousLength);
    }
  }
  function finish() {
    if (subagents) showSubagents(subagents.finish());
    chat.streamingText = undefined;
    const changed: number[] = [];
    for (const [index, entry] of chat.messages.entries()) {
      if ("kind" in entry && entry.kind === "tool" && entry.status === "running") {
        entry.status = "failed";
        changed.push(index);
      }
    }
    trackChangedMessages(chat, changed);
  }
  return { observe, finish };
}
