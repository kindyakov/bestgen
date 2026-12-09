import type { ChatEntry } from "@bestgen/workerdeck/chat";

type ContentBlock = { type: string; [key: string]: unknown };

export function recordToolCalls(messages: ChatEntry[], content: readonly ContentBlock[]) {
  for (const part of content) {
    if (part.type !== "tool_use" || typeof part.id !== "string" || typeof part.name !== "string")
      continue;
    if (messages.some((entry) => entry.id === part.id)) continue;
    messages.push({
      id: part.id,
      kind: "tool",
      name: part.name,
      status: "running",
      input: part.input ?? null,
    });
  }
}

export function recordToolResults(messages: ChatEntry[], content: readonly ContentBlock[]) {
  const updated: number[] = [];
  for (const part of content) {
    if (part.type !== "tool_result") continue;
    const index = messages.findIndex((entry) => entry.id === part.tool_use_id);
    const tool = messages[index];
    if (!tool || !("kind" in tool) || tool.kind !== "tool") continue;
    updated.push(index);
    const isError = part.is_error === true;
    tool.status = isError ? "failed" : "settled";
    const text =
      typeof part.content === "string"
        ? part.content
        : Array.isArray(part.content)
          ? part.content
              .flatMap((block) =>
                block?.type === "text" && typeof block.text === "string" ? [block.text] : [],
              )
              .join("\n")
          : "";
    if (text) {
      tool.result = {
        text,
        isError,
        ...(part.truncated === true && { truncated: true }),
        ...(typeof part.total_chars === "number" && { totalChars: part.total_chars }),
      };
    }
  }
  return updated;
}
