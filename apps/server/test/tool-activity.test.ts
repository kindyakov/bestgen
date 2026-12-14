import { expect, test } from "bun:test";
import type { ChatEntry } from "@bestgen/workerdeck/chat";
import {
  recordToolCalls,
  recordToolResults,
} from "../src/features/agent-turns/execution/tool-activity";

test("chat retains WorkerDeck tool parameters and attaches results to the matching calls", () => {
  const messages: ChatEntry[] = [];
  const calls = [
    { type: "tool_use", id: "command", name: "CodexCommand", input: { command: "Get-Location" } },
    {
      type: "tool_use",
      id: "edit",
      name: "CodexFileChange",
      input: { changes: [{ path: "scenario.md" }] },
    },
  ];
  recordToolCalls(messages, calls);
  recordToolCalls(messages, calls);
  expect(messages).toHaveLength(2);
  expect(messages[0]).toMatchObject({ status: "running", input: calls[0]?.input });
  recordToolResults(messages, [
    {
      type: "tool_result",
      tool_use_id: "edit",
      content: [{ type: "text", text: "Доступ запрещён" }],
      is_error: true,
    },
    {
      type: "tool_result",
      tool_use_id: "command",
      content: "Текущая папка проекта",
      truncated: true,
      total_chars: 12_000,
    },
  ]);
  expect(JSON.parse(JSON.stringify(messages))).toEqual([
    {
      id: "command",
      kind: "tool",
      name: "CodexCommand",
      status: "settled",
      input: calls[0]?.input,
      result: {
        text: "Текущая папка проекта",
        isError: false,
        truncated: true,
        totalChars: 12_000,
      },
    },
    {
      id: "edit",
      kind: "tool",
      name: "CodexFileChange",
      status: "failed",
      input: calls[1]?.input,
      result: { text: "Доступ запрещён", isError: true },
    },
  ]);
});
