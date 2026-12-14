import { expect, test } from "bun:test";
import { createRequire } from "node:module";

// Resolve the same transitive dependency that the WorkerDeck gateway uses.
const gatewayRequire = createRequire(import.meta.resolve("workerdeck"));
const serverRequire = createRequire(gatewayRequire.resolve("@workerdeck/server"));
const { CodexRunner, JsonRpcError } = await import(serverRequire.resolve("@workerdeck/core"));

type TurnResult = { type: string; isError: boolean; errors?: string[] };
type Notification = (method: string, params: unknown) => void;

const turnRequests = new Set([
  "thread/resume",
  "thread/start",
  "thread/compact/start",
  "turn/start",
]);

async function sendToCodex(
  text: string,
  resumeResult: () => { thread: { id: string } },
  precedingMessage?: string,
) {
  const requests: { method: string; params: unknown }[] = [];
  let notify: Notification = () => {};
  const runner = new CodexRunner({
    cwd: process.cwd(),
    resume: "original-thread",
    env: {},
    connectFn: () => ({
      async request(method: string, params: unknown) {
        requests.push({ method, params });
        switch (method) {
          case "thread/resume":
            return resumeResult();
          case "thread/start":
            return { thread: { id: "replacement-thread" } };
          case "thread/compact/start": {
            const turn = { id: "compact-turn", status: "completed" };
            const { threadId } = params as { threadId: string };
            queueMicrotask(() => {
              const params = {
                threadId,
                turnId: turn.id,
                item: { id: "compacted", type: "contextCompaction" },
              };
              notify("turn/started", { threadId, turn: { ...turn, status: "inProgress" } });
              notify("item/started", params);
              notify("item/completed", params);
              notify("turn/completed", { threadId, turn });
            });
            return {};
          }
          case "turn/start": {
            const turn = { id: "normal-turn", status: "completed" };
            const { threadId } = params as { threadId: string };
            queueMicrotask(() => {
              notify("turn/started", { threadId, turn: { ...turn, status: "inProgress" } });
              notify("turn/completed", { threadId, turn });
            });
            return { turn };
          }
          default:
            return {};
        }
      },
      notify() {},
      onNotification(handler: Notification) {
        notify = handler;
      },
      onRequest() {},
      onClose() {},
      close() {},
    }),
  });
  try {
    let confirmed = false;
    let remaining = precedingMessage ? 2 : 1;
    const result = await new Promise<TurnResult>((resolve) => {
      runner.subscribe((event: TurnResult & { pending?: boolean; parentToolUseId?: string }) => {
        if (event.type === "context_compacted" && !event.pending && !event.parentToolUseId)
          confirmed = true;
        if (event.type === "turn_result" && --remaining === 0) resolve(event);
      });
      if (precedingMessage) runner.sendMessage(precedingMessage);
      runner.sendMessage(text);
    });
    return {
      requests: requests.filter(({ method }) => turnRequests.has(method)),
      confirmed,
      result,
      threadId: runner.sdkSessionId,
    };
  } finally {
    runner.close();
  }
}

function missingRollout(): never {
  throw new JsonRpcError(-32600, "no rollout found for thread id original-thread");
}

test("Codex compaction preserves a thread with a missing rollout", async () => {
  const { requests, result, threadId } = await sendToCodex("/compact", missingRollout);
  expect(requests.map(({ method }) => method)).toEqual(["thread/resume"]);
  expect(result.isError).toBe(true);
  expect(result.errors).toEqual(["no rollout found for thread id original-thread"]);
  expect(threadId).toBe("original-thread");
});

test("Codex compacts the resumed thread and reports completion", async () => {
  const { requests, result, threadId, confirmed } = await sendToCodex("/compact", () => ({
    thread: { id: "original-thread" },
  }));
  expect(requests).toEqual([
    { method: "thread/resume", params: expect.objectContaining({ threadId: "original-thread" }) },
    { method: "thread/compact/start", params: { threadId: "original-thread" } },
  ]);
  expect(result.isError).toBe(false);
  expect(confirmed).toBe(true);
  expect(threadId).toBe("original-thread");
});

test("Codex compaction rejects a different thread returned by resume", async () => {
  const { requests, result, threadId } = await sendToCodex("/compact", () => ({
    thread: { id: "replacement-thread" },
  }));
  expect(requests.map(({ method }) => method)).toEqual(["thread/resume"]);
  expect(result.isError).toBe(true);
  expect(threadId).toBe("original-thread");
});

test("an ordinary Codex message starts a new thread when resume loses the rollout", async () => {
  const { requests, result } = await sendToCodex("continue", missingRollout);
  expect(requests).toEqual([
    { method: "thread/resume", params: expect.objectContaining({ threadId: "original-thread" }) },
    { method: "thread/start", params: expect.anything() },
    {
      method: "turn/start",
      params: expect.objectContaining({
        threadId: "replacement-thread",
        input: [expect.objectContaining({ type: "text", text: "continue" })],
      }),
    },
  ]);
  expect(result.isError).toBe(false);
});

test("queued compaction does not compact a thread created by an earlier turn", async () => {
  const { requests, result, threadId } = await sendToCodex("/compact", missingRollout, "continue");
  expect(requests.map(({ method }) => method)).toEqual([
    "thread/resume",
    "thread/start",
    "turn/start",
  ]);
  expect(result.isError).toBe(true);
  expect(threadId).toBe("replacement-thread");
});
