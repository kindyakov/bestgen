import { expect, test } from "bun:test";
import { chatFixture } from "./agent-chat-fixture";

test("a later Codex tool result updates the original subagent without duplicating it", async () => {
  const fixture = await chatFixture();
  try {
    const first = await fixture.send("Проверь монтаж", async ({ emit }) => {
      emit({
        type: "assistant_message",
        uuid: "subagent-start",
        message: {
          content: [
            {
              type: "tool_use",
              id: "subagent-a",
              name: "CodexAgent",
              input: { agentThreadId: "thread-a", subagent_type: "Монтаж" },
            },
            {
              type: "tool_use",
              id: "subagent-b",
              name: "CodexAgent",
              input: { agentThreadId: "thread-b", subagent_type: "Звук" },
            },
            {
              type: "tool_use",
              id: "spawn",
              name: "CodexCollab",
              input: {
                tool: "spawnAgent",
                receiverThreadIds: ["thread-a"],
                prompt: "Проверь монтаж",
              },
            },
          ],
        },
      });
    });
    const firstTurn = first.messages[0].turn;
    const pending = await fixture.waitForIdle();
    expect(pending.subagents).toEqual([
      expect.objectContaining({
        id: "subagent-a",
        turn: firstTurn,
        status: "unknown",
        task: "Проверь монтаж",
      }),
      expect.objectContaining({ id: "subagent-b", turn: firstTurn, status: "unknown" }),
    ]);
    await fixture.send("Продолжай", async ({ emit }) => {
      emit({
        type: "user_message",
        message: {
          content: [
            { type: "tool_result", tool_use_id: "other-tool", content: "Посторонний результат" },
            { type: "tool_result", tool_use_id: "subagent-a", content: "Монтаж проверен" },
          ],
        },
      });
    });
    const settled = await fixture.waitForIdle();
    expect(settled.subagents).toEqual([
      expect.objectContaining({
        id: "subagent-a",
        turn: firstTurn,
        status: "done",
        result: "Монтаж проверен",
        task: "Проверь монтаж",
      }),
      expect.objectContaining({ id: "subagent-b", turn: firstTurn, status: "unknown" }),
    ]);
    await fixture.restart();
    expect((await fixture.chat()).subagents).toEqual(settled.subagents);
  } finally {
    await fixture.close();
  }
}, 25_000);
