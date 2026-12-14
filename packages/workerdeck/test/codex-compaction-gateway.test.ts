import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { hostAuth, WorkerDeckClient, type SessionHandleEvents } from "@workerdeck/client";
import { compactCodexContext, supportsCodexCompaction } from "../src/codex-interactions";
import { steerCodex } from "../src/steer";

type Handle = ReturnType<WorkerDeckClient["attach"]>;
type Event = SessionHandleEvents["event"];

function nextEvent<K extends keyof SessionHandleEvents>(
  handle: Handle,
  name: K,
  matches: (event: SessionHandleEvents[K]) => boolean = () => true,
) {
  const result = Promise.withResolvers<SessionHandleEvents[K]>();
  const timeout = setTimeout(() => {
    off();
    result.reject(new Error(`Timed out waiting for ${name}`));
  }, 4_000);
  const off = handle.on(name, (event) => {
    if (!matches(event)) return;
    clearTimeout(timeout);
    off();
    result.resolve(event);
  });
  return result.promise;
}

async function startGateway(dir: string, configure?: string) {
  const executable = join(dir, process.platform === "win32" ? "fake-codex.exe" : "fake-codex");
  if (!(await Bun.file(executable).exists())) {
    const compile = Bun.spawn(
      [
        process.execPath,
        "build",
        "--compile",
        "--outfile",
        executable,
        join(import.meta.dir, "fixtures/codex-app-server.ts"),
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    if ((await compile.exited) !== 0) throw new Error(await new Response(compile.stderr).text());
  }
  const config = join(dir, "gateway.mjs");
  await writeFile(
    config,
    `${configure ?? ""}
  export default {
    allowedCwdRoots: [${JSON.stringify(dir)}],
    checkCredentials: false,
    profiles: [{ name: "codex", engine: "codex" }],
    buildRunnerConfig: (config) => ({ ...config, codexPathOverride: ${JSON.stringify(executable)} }),
  };`,
  );
  const listener = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: { data() {} },
  });
  const port = String(listener.port);
  listener.stop(true);
  const cli = join(dirname(fileURLToPath(import.meta.resolve("workerdeck"))), "cli.mjs");
  const key = "test-key-codex-compaction";
  const gateway = Bun.spawn(
    [
      process.execPath,
      "--no-env-file",
      cli,
      "--config",
      config,
      "--state-dir",
      join(dir, "state"),
      "--host",
      "127.0.0.1",
      "--port",
      port,
    ],
    {
      cwd: dir,
      env: { ...process.env, WORKERDECK_AUTH_KEY: key },
      stdout: "ignore",
      stderr: "inherit",
    },
  );
  const stop = async () => {
    gateway.kill();
    await gateway.exited;
  };
  const baseUrl = `http://127.0.0.1:${port}/v1`;
  const client = new WorkerDeckClient({ baseUrl, ...hostAuth({ baseUrl, key }) });
  for (let attempt = 0; attempt < 80 && gateway.exitCode === null; attempt++) {
    if (await client.meta().catch(() => undefined)) return { client, stop };
    await Bun.sleep(50);
  }
  await stop();
  throw new Error("WorkerDeck gateway failed to start");
}

const idle = (event: Event) => event.type === "status_changed" && event.status === "idle";

function nextFrame(socket: WebSocket, type: string) {
  const result = Promise.withResolvers<Record<string, unknown>>();
  const timer = setTimeout(() => {
    socket.removeEventListener("message", receive);
    result.reject(new Error(`Timed out waiting for ${type}`));
  }, 4000);
  function receive(event: MessageEvent) {
    const frame = JSON.parse(String(event.data));
    if (frame.type !== type) return;
    socket.removeEventListener("message", receive);
    clearTimeout(timer);
    result.resolve(frame);
  }
  socket.addEventListener("message", receive);
  return result.promise;
}

test("the installed gateway preserves a definitive prompt refusal across reconnect", async () => {
  const dir = await mkdtemp(join(tmpdir(), "bestgen-workerdeck-prompt-"));
  let gateway: Awaited<ReturnType<typeof startGateway>> | undefined;
  const sockets: WebSocket[] = [];
  try {
    gateway = await startGateway(dir);
    const session = await gateway.client.createSession({ cwd: dir, profile: "codex" });
    const request = {
      type: "user_message",
      clientId: "same-request",
      generation: session.conversation ?? 1,
      text: "Prompt with an unavailable attachment",
    };
    const first = gateway.client.openSocket(session.id, 0);
    sockets.push(first);
    await nextFrame(first, "attached");
    const refused = nextFrame(first, "ack");
    first.send(JSON.stringify({ ...request, attachmentIds: ["missing"] }));
    expect(await refused).toEqual({ type: "ack", clientId: request.clientId, notDelivered: true });
    first.close();
    const second = gateway.client.openSocket(session.id, 0);
    sockets.push(second);
    await nextFrame(second, "attached");
    const replay = nextFrame(second, "ack");
    second.send(JSON.stringify(request));
    expect(await replay).toEqual({ type: "ack", clientId: request.clientId, notDelivered: true });
  } finally {
    for (const socket of sockets) socket.close();
    await gateway?.stop();
    await rm(dir, { recursive: true, force: true });
  }
}, 25_000);

test("the installed gateway steers long replies and correlates refusals without ending the active turn", async () => {
  const dir = await mkdtemp(join(tmpdir(), "bestgen-workerdeck-steer-"));
  let gateway: Awaited<ReturnType<typeof startGateway>> | undefined;
  let handle: Handle | undefined;
  try {
    gateway = await startGateway(dir);
    const cwd = dir;
    const session = await gateway.client.createSession({ cwd, profile: "codex" });
    handle = gateway.client.attach(session.id);
    const attached = await nextEvent(handle, "attached");
    const generation = attached.session.conversation ?? 1;
    expect(attached.steerOnly).toBe(true);
    const failures: string[] = [];
    handle.on("protocolError", (error) => failures.push(error));
    const running = nextEvent(
      handle,
      "event",
      (event) => event.type === "status_changed" && event.status === "running",
    );
    handle.send("regular turn");
    await running;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (
        (
          await Bun.file(join(dir, "requests"))
            .text()
            .catch(() => "")
        ).includes("turn/start")
      )
        break;
      await Bun.sleep(20);
    }
    // The local App Server writes the turn ID before WorkerDeck can steer it.
    await Bun.sleep(100);
    expect(
      await Promise.all([
        steerCodex(handle, generation + 1, "stale", "wrong conversation"),
        steerCodex(handle, generation, "oversize", "a".repeat(20_001)),
        steerCodex(handle, generation, "review", "я".repeat(15_600)),
      ]),
    ).toEqual(["unavailable", "unavailable", "delivered"]);
    await writeFile(join(dir, "unsupported-steer"), "");
    expect(await steerCodex(handle, generation, "unsupported", "another review")).toBe(
      "unavailable",
    );
    expect(failures).toEqual([]);
    const done = nextEvent(handle, "event", idle);
    handle.interrupt();
    await done;
    expect(await steerCodex(handle, generation, "after-interrupt", "too late")).toBe("unavailable");
    expect((await Bun.file(join(dir, "requests")).text()).match(/turn\/steer/g)).toHaveLength(1);
  } finally {
    handle?.detach();
    await gateway?.stop();
    await rm(dir, { recursive: true, force: true });
  }
}, 25_000);

test("the installed gateway refuses racing and stale requests, then compacts the current idle Codex thread", async () => {
  const dir = await mkdtemp(join(tmpdir(), "bestgen-workerdeck-compact-"));
  const handles: Handle[] = [];
  let gateway: Awaited<ReturnType<typeof startGateway>> | undefined;
  try {
    gateway = await startGateway(dir);
    const { client } = gateway;
    expect(supportsCodexCompaction((await client.getProfile("codex")).profile.capabilities)).toBe(
      true,
    );
    await writeFile(join(dir, "release-turn"), "");
    const created = await client.createSession({ cwd: dir, profile: "codex", prompt: "prepare" });
    const regular = client.attach(created.id);
    handles.push(regular);
    await nextEvent(regular, "attached");
    await nextEvent(regular, "event", idle);
    await rm(join(dir, "release-turn"));
    const snapshot = await client.getSession(created.id);
    if (!snapshot.sdkSessionId) throw new Error("The fake Codex thread was not created");
    const conversation = snapshot.conversation ?? 1;
    const guarded = client.attach(created.id, { afterSeq: snapshot.lastSeq });
    handles.push(guarded);
    expect((await nextEvent(guarded, "attached")).compactContext).toBe(true);

    const running = nextEvent(
      regular,
      "event",
      (event) => event.type === "status_changed" && event.status === "running",
    );
    regular.send("regular turn");
    await running;
    const busy = nextEvent(guarded, "protocolError");
    guarded.compactContext(conversation, snapshot.sdkSessionId);
    expect(await busy).toBe("Codex is busy");
    const done = nextEvent(regular, "event", idle);
    await writeFile(join(dir, "release-turn"), "");
    await done;

    const wrongThread = nextEvent(guarded, "protocolError");
    guarded.compactContext(conversation, "another-thread");
    expect(await wrongThread).toBe("Codex thread changed before compaction");
    const wrongConversation = nextEvent(guarded, "protocolError");
    guarded.compactContext(conversation + 1, snapshot.sdkSessionId);
    expect(await wrongConversation).toContain("conversation");
    let accepted = false;
    await compactCodexContext(client, await client.getSession(created.id), {
      timeoutMs: 4_000,
      usage() {},
      attached() {
        accepted = true;
      },
    });
    expect(accepted).toBe(true);
    expect((await readFile(join(dir, "requests"), "utf8")).trim().split("\n")).toEqual([
      "turn/start",
      "turn/start",
      "thread/compact/start",
    ]);
  } finally {
    for (const handle of handles) handle.detach();
    await gateway?.stop();
    await rm(dir, { recursive: true, force: true });
  }
}, 20_000);

test("the installed gateway with no guarded runner capability refuses compaction without sending a Codex prompt", async () => {
  const dir = await mkdtemp(join(tmpdir(), "bestgen-workerdeck-compact-"));
  const cliRequire = createRequire(import.meta.resolve("workerdeck"));
  const serverRequire = createRequire(cliRequire.resolve("@workerdeck/server"));
  const core = pathToFileURL(serverRequire.resolve("@workerdeck/core")).href;
  const withoutRunnerGuard = `
    import { CodexRunner } from ${JSON.stringify(core)};
    delete CodexRunner.prototype.tryCompactContext;
  `;
  let gateway: Awaited<ReturnType<typeof startGateway>> | undefined;
  let handle: Handle | undefined;
  try {
    gateway = await startGateway(dir, withoutRunnerGuard);
    const { client } = gateway;
    await writeFile(join(dir, "release-turn"), "");
    const created = await client.createSession({ cwd: dir, profile: "codex", prompt: "prepare" });
    handle = client.attach(created.id);
    await nextEvent(handle, "event", idle);
    const snapshot = await client.getSession(created.id);
    if (!snapshot.sdkSessionId) throw new Error("The fake Codex thread was not created");
    await expect(
      compactCodexContext(client, snapshot, { timeoutMs: 4_000, usage() {}, attached() {} }),
    ).rejects.toThrow("Шлюз WorkerDeck не поддерживает безопасное сжатие контекста");
    const refused = nextEvent(handle, "protocolError");
    handle.compactContext(snapshot.conversation ?? 1, snapshot.sdkSessionId);
    expect(await refused).toBe("WorkerDeck does not support guarded compaction");
    expect((await readFile(join(dir, "requests"), "utf8")).trim()).toBe("turn/start");
  } finally {
    handle?.detach();
    await gateway?.stop();
    await rm(dir, { recursive: true, force: true });
  }
}, 20_000);
