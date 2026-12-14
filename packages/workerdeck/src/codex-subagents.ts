import type { SessionHandleEvents } from "@workerdeck/client";
import type { ChatSubagent } from "./chat";

type Event = SessionHandleEvents["event"];
type AgentRecord = ChatSubagent & { threadId?: string };

export const isCodexSubagentTool = (name: string) => name === "CodexAgent";

export function trackCodexSubagents(turn: string, previous: readonly ChatSubagent[] = []) {
  const agents = new Map<string, AgentRecord>(previous.map((agent) => [agent.id, { ...agent }]));
  const tasks = new Map<string, string>();

  function observe(event: Event) {
    if (event.type !== "assistant_message" && event.type !== "user_message") return;
    if (event.replay || !Array.isArray(event.message.content)) return;
    let updated = false;
    for (const part of event.message.content) {
      if (
        part.type === "tool_use" &&
        typeof part.name === "string" &&
        typeof part.id === "string"
      ) {
        const input = part.input as Record<string, unknown> | undefined;
        if (isCodexSubagentTool(part.name) && typeof input?.agentThreadId === "string") {
          const current = agents.get(part.id);
          const name =
            typeof input.subagent_type === "string" ? input.subagent_type : current?.name;
          if (current && current.name === name && current.threadId === input.agentThreadId)
            continue;
          agents.set(part.id, {
            id: part.id,
            turn,
            status: "running",
            ...current,
            threadId: current?.threadId ?? input.agentThreadId,
            name,
          });
          updated = true;
        } else if (
          part.name === "CodexCollab" &&
          input?.tool === "spawnAgent" &&
          Array.isArray(input.receiverThreadIds) &&
          typeof input.prompt === "string" &&
          input.prompt.trim()
        ) {
          for (const thread of input.receiverThreadIds) {
            if (typeof thread !== "string" || tasks.get(thread) === input.prompt) continue;
            tasks.set(thread, input.prompt);
            updated = true;
          }
        }
      } else if (part.type === "tool_result" && typeof part.tool_use_id === "string") {
        const agent = agents.get(part.tool_use_id);
        if (!agent) continue;
        const status = part.is_error ? "failed" : "done";
        const result =
          (typeof part.content === "string"
            ? part.content
            : Array.isArray(part.content)
              ? part.content
                  .flatMap((block) =>
                    block?.type === "text" && typeof block.text === "string" ? [block.text] : [],
                  )
                  .join("\n")
              : undefined
          )?.trim() || agent.result;
        if (status === agent.status && result === agent.result) continue;
        agent.status = status;
        agent.result = result;
        updated = true;
      }
    }
    if (updated && agents.size) return snapshot();
  }

  function snapshot() {
    return Array.from(agents.values(), ({ threadId, ...agent }) => ({
      ...agent,
      task: (threadId && tasks.get(threadId)) || agent.task,
    }));
  }

  return {
    observe,
    finish() {
      for (const agent of agents.values()) {
        if (agent.status === "running") agent.status = "unknown";
      }
      return snapshot();
    },
  };
}
