import { expect, test } from "bun:test";
import { WorkerDeckClient } from "@workerdeck/client";
import { compactCodexContext } from "../src/codex-interactions";

const original = { id: "session-a", conversation: 2, sdkSessionId: "thread-a", status: "idle" };

function gateway(attached: Partial<typeof original>, compactContext?: true) {
  const received: object[] = [];
  const attachments: URL[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, server) {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/ws")) {
        attachments.push(url);
        if (server.upgrade(request)) return;
      }
      return Response.json({ sessions: [original] });
    },
    websocket: {
      open(socket) {
        socket.send(
          JSON.stringify({
            type: "attached",
            session: { ...original, ...attached },
            compactContext,
          }),
        );
      },
      message(socket, message) {
        const frame = JSON.parse(String(message));
        received.push(frame);
        const events = [
          { type: "turn_result", isError: false },
          { type: "context_compacted" },
          { type: "turn_result", isError: false },
          { type: "status_changed", status: "idle" },
        ];
        for (const [index, event] of events.entries()) {
          if (index === 1) socket.send(JSON.stringify({ type: "context_compaction_accepted" }));
          socket.send(
            JSON.stringify({ type: "event", event: { ...event, seq: index + 1, ts: Date.now() } }),
          );
        }
      },
    },
  });
  return {
    client: new WorkerDeckClient({ baseUrl: server.url.href }),
    attachments,
    received,
    [Symbol.dispose]: () => server.stop(true),
  };
}

for (const [changed, attached] of Object.entries({
  session: { id: "session-b" },
  conversation: { conversation: 3 },
  thread: { sdkSessionId: "thread-b" },
})) {
  test(`compaction refuses an attachment with a different ${changed}`, async () => {
    using fixture = gateway(attached, true);
    const [session] = await fixture.client.listSessions();
    await expect(
      compactCodexContext(fixture.client, session!, {
        timeoutMs: 1_000,
        attached() {},
        usage() {},
      }),
    ).rejects.toThrow("Контекст Codex изменился");
    expect(fixture.received).toEqual([]);
  });
}

test("compaction sends the selected generation and thread on a live attachment", async () => {
  using fixture = gateway({}, true);
  const [session] = await fixture.client.listSessions();
  await compactCodexContext(fixture.client, session!, {
    timeoutMs: 1_000,
    attached() {},
    usage() {},
  });
  expect(fixture.attachments).toHaveLength(1);
  expect(fixture.attachments[0]!.searchParams.has("conversation")).toBe(false);
  expect(fixture.received).toEqual([
    expect.objectContaining({
      type: "compact_context",
      generation: 2,
      expectedSdkSessionId: "thread-a",
    }),
  ]);
});

test("compaction sends nothing to a gateway without guarded compaction support", async () => {
  using fixture = gateway({});
  const [session] = await fixture.client.listSessions();
  await expect(
    compactCodexContext(fixture.client, session!, {
      timeoutMs: 1_000,
      attached() {},
      usage() {},
    }),
  ).rejects.toThrow("Шлюз WorkerDeck не поддерживает безопасное сжатие контекста");
  expect(fixture.received).toEqual([]);
});
