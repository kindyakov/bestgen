import { expect, test } from "bun:test";
import { chatFixture } from "./agent-chat-fixture";

test("Codex skips a question request whose answers cannot be distinguished", async () => {
  const fixture = await chatFixture();
  try {
    await fixture.send("Уточни композицию", async ({ ask }) => {
      expect(
        await ask({
          id: "ambiguous",
          input: {
            questions: [
              { question: "Как оформить?", options: [{ label: "Ярко" }] },
              { question: "Как оформить?", options: [{ label: "Сдержанно" }] },
            ],
          },
        }),
      ).toEqual({
        behavior: "deny",
        message: "Не удалось показать уточнение Codex. Задайте различимые вопросы.",
      });
    });
    const settled = await fixture.waitForIdle();
    expect(settled.question).toBeUndefined();
    expect(settled.messages).toContainEqual(expect.objectContaining({ text: "Готово" }));
  } finally {
    await fixture.close();
  }
}, 25_000);

test("an expired Codex question does not hide a later question or accept an answer", async () => {
  const fixture = await chatFixture();
  const path = `/projects/${fixture.projectId}/chat/codex`;
  const nextId = "q".repeat(220);
  const answer = "а".repeat(10_001);
  const questions = Array.from({ length: 31 }, (_, index) => ({
    question: `Вопрос ${index + 1}`,
    options: [],
  }));
  try {
    await fixture.send("Уточни детали", async ({ ask, emit }) => {
      void ask({
        id: "expires",
        expiresAt: Date.now() + 1_000,
        input: { questions: [{ question: "Одно уточнение?", options: [] }] },
      });
      expect(await ask({ id: nextId, input: { questions } })).toEqual({
        behavior: "allow",
        updatedInput: {
          answers: Object.fromEntries(questions.map(({ question }) => [question, answer])),
        },
      });
      emit({ type: "permission_resolved", requestId: "expires", resolvedBy: "timeout" });
    });
    await fixture.waitFor(async () => {
      if ((await fixture.chat()).question?.id === "expires") return true;
    });
    await fixture.waitFor(async () => {
      if ((await fixture.chat()).question?.id === nextId) return true;
    });
    await expect(
      fixture.request(`${path}/question`, { requestId: "expires", answers: [["Поздно"]] }),
    ).rejects.toThrow("уже завершён");
    await fixture.request(`${path}/question`, {
      requestId: nextId,
      answers: questions.map(() => [answer]),
    });
    expect((await fixture.waitForIdle()).question).toBeUndefined();
  } finally {
    await fixture.close();
  }
}, 25_000);

test("a WorkerDeck Codex question accepts a choice and free text in the original turn", async () => {
  const fixture = await chatFixture();
  const requestId = "codex-clarification";
  const path = `/projects/${fixture.projectId}/chat/codex`;
  try {
    await fixture.send("Настрой сцену", async ({ ask }) => {
      expect(
        await ask({
          id: requestId,
          input: {
            questions: [
              { question: "Как оформить сцену?", options: [{ label: "Сдержанно" }] },
              { question: "Какой заголовок?", options: [] },
            ],
          },
        }),
      ).toEqual({
        behavior: "allow",
        updatedInput: {
          answers: { "Как оформить сцену?": "Сдержанно", "Какой заголовок?": "Старт" },
        },
      });
    });
    const pending = await fixture.waitFor(async () => (await fixture.chat()).question);
    expect(pending.id).toBe(requestId);
    expect(pending.questions).toHaveLength(2);
    expect((await fixture.chat()).permission).toBeUndefined();
    await expect(
      fixture.request(`${path}/question`, {
        requestId: "outdated",
        answers: [["Сдержанно"], ["Старт"]],
      }),
    ).rejects.toThrow("уже завершён");
    const deliveries = await Promise.allSettled([
      fixture.request(`${path}/question`, { requestId, answers: [["Сдержанно"], ["Старт"]] }),
      fixture.request(`${path}/question`, { requestId, answers: [["Сдержанно"], ["Старт"]] }),
    ]);
    expect(deliveries.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    const settled = await fixture.waitForIdle();
    expect(settled.question).toBeUndefined();
    expect(
      settled.messages.filter((entry) => "role" in entry && entry.role === "author"),
    ).toHaveLength(1);
    expect(settled.messages).toContainEqual(expect.objectContaining({ text: "Готово" }));
  } finally {
    await fixture.close();
  }
}, 25_000);

test("the Codex turn tracks parallel subagents by their tool use IDs and restores their results", async () => {
  const fixture = await chatFixture();
  const settle = Promise.withResolvers<void>();
  const agent = (id: string, thread: string, name: string) => ({
    type: "tool_use",
    id,
    name: "CodexAgent",
    input: { agentThreadId: thread, subagent_type: name },
  });
  try {
    const sent = await fixture.send("Проверь монтаж и озвучку", async ({ emit }) => {
      const start = {
        type: "assistant_message",
        uuid: "codex-agent-started",
        message: { content: [agent("a", "thread-1", "Монтаж"), agent("b", "thread-2", "Аудио")] },
      };
      emit(start);
      emit(start);
      emit({
        type: "assistant_message",
        uuid: "codex-spawn",
        message: {
          content: [
            {
              type: "tool_use",
              id: "spawn",
              name: "CodexCollab",
              input: {
                tool: "spawnAgent",
                receiverThreadIds: ["thread-1"],
                prompt: "Проверить стыки",
              },
            },
          ],
        },
      });
      await settle.promise;
      emit({
        type: "user_message",
        message: {
          content: [
            { type: "tool_result", tool_use_id: "a", content: "Стыки проверены" },
            {
              type: "tool_result",
              tool_use_id: "b",
              content: "Запись не читается",
              is_error: true,
            },
          ],
        },
      });
    });
    const running = await fixture.waitFor(async () => {
      const agents = (await fixture.chat()).subagents;
      if (agents?.some(({ task }) => task === "Проверить стыки")) return agents;
    });
    const parent = sent.messages[0].turn;
    expect(running).toEqual([
      expect.objectContaining({ turn: parent, name: "Монтаж", status: "running" }),
      expect.objectContaining({ turn: parent, name: "Аудио", status: "running" }),
    ]);
    settle.resolve();
    const completed = await fixture.waitForIdle();
    expect(completed.subagents).toEqual([
      expect.objectContaining({ status: "done", result: "Стыки проверены" }),
      expect.objectContaining({ status: "failed", result: "Запись не читается" }),
    ]);
    await fixture.restart();
    expect((await fixture.chat()).subagents).toEqual(completed.subagents);
  } finally {
    settle.resolve();
    await fixture.close();
  }
}, 25_000);

test("clearing the Codex context keeps the transcript and starts the next turn in a new conversation", async () => {
  const fixture = await chatFixture();
  const path = `/projects/${fixture.projectId}/chat/codex`;
  try {
    const stop = Promise.withResolvers<void>();
    await fixture.send("Запомни проект", async ({ conversation, emit }) => {
      expect(conversation).toBe(1);
      emit({ type: "context_usage", usage: { totalTokens: 10, maxTokens: 100 } });
      await stop.promise;
    });
    await expect(fixture.request(`${path}/clear`, {})).rejects.toThrow("активного запроса");
    stop.resolve();
    const before = await fixture.waitForIdle();
    expect(before.contextUsage?.totalTokens).toBe(10);

    fixture.setClearContextSupport(false);
    expect((await fixture.request(`${path}/options`)).clearContext).toBe(false);
    await expect(fixture.request(`${path}/clear`, {})).rejects.toThrow("не поддерживает");

    fixture.setClearContextSupport(true);
    fixture.setClearRefusal("Codex refused to clear.");
    await expect(fixture.request(`${path}/clear`, {})).rejects.toThrow("Codex refused to clear.");
    expect((await fixture.chat()).contextUsage?.totalTokens).toBe(10);
    fixture.setClearRefusal(undefined);

    expect((await fixture.request(`${path}/options`)).clearContext).toBe(true);
    const cleared = await fixture.request(`${path}/clear`, {});
    expect(cleared.messages).toEqual(before.messages);
    expect(cleared.contextUsage).toBeUndefined();
    await fixture.send("Что ты помнишь?", async ({ conversation }) => {
      expect(conversation).toBe(2);
    });
    const settled = await fixture.waitForIdle();
    expect(
      settled.messages.filter((entry) => "role" in entry && entry.role === "author"),
    ).toHaveLength(2);
  } finally {
    await fixture.close();
  }
}, 25_000);
