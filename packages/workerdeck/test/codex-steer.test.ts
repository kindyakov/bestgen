import { expect, test } from "bun:test";
import { createRequire } from "node:module";

const gatewayRequire = createRequire(import.meta.resolve("workerdeck"));
const serverRequire = createRequire(gatewayRequire.resolve("@workerdeck/server"));
const { CodexRunner, JsonRpcError } = await import(serverRequire.resolve("@workerdeck/core"));

test.each(["delivered", "unavailable", "unknown"] as const)(
  "Codex guarded steer returns %s without starting another turn",
  async (outcome) => {
    const started = Promise.withResolvers<void>();
    const completed = Promise.withResolvers<void>();
    const calls: unknown[] = [];
    let turns = 0;
    let notify: (method: string, params: unknown) => void = () => {};
    const runner = new CodexRunner({
      cwd: process.cwd(),
      env: {},
      connectFn: () => ({
        async request(method: string, params: unknown) {
          if (method === "thread/start") return { thread: { id: "thread" } };
          if (method === "turn/start") {
            turns++;
            const turn = { id: "active-turn", status: "inProgress" };
            notify("turn/started", { threadId: "thread", turn });
            started.resolve();
            return { turn };
          }
          if (method === "turn/steer") {
            calls.push(params);
            if (outcome === "unknown") throw new Error("Transport disconnected");
            if (outcome === "unavailable") throw new JsonRpcError(-32601, "Method not found");
            return { turnId: "active-turn" };
          }
          return {};
        },
        notify() {},
        onNotification(handler: typeof notify) {
          notify = handler;
        },
        onRequest() {},
        onClose() {},
        close() {},
      }),
    });
    try {
      runner.subscribe((event: { type: string }) => {
        if (event.type === "turn_result") completed.resolve();
      });
      runner.sendMessage("Begin");
      await started.promise;
      expect(await runner.trySteer("Use larger titles")).toBe(outcome);
      notify("turn/completed", {
        threadId: "thread",
        turn: { id: "active-turn", status: "completed" },
      });
      await completed.promise;
      expect(turns).toBe(1);
      expect(runner.pendingInput()).toBe(0);
      expect(calls).toEqual([
        {
          threadId: "thread",
          expectedTurnId: "active-turn",
          input: [expect.objectContaining({ type: "text", text: "Use larger titles" })],
        },
      ]);
    } finally {
      runner.close();
    }
  },
);
