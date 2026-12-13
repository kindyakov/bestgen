import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatState } from "@bestgen/workerdeck/chat";

type Session = { id: string; cwd: string; profile: string; conversation: number };
type Turn = {
  workspace: string;
  interrupted: Promise<void>;
  voice<T>(input: object): Promise<T>;
};
type TurnAction = (turn: Turn) => Promise<void>;
type Provider = (request: Request) => Response | Promise<Response>;
type SocketState = { seq: number; interrupted: () => void };

async function waitFor<T>(read: () => Promise<T | undefined>) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const value = await read();
    if (value !== undefined) return value;
    await Bun.sleep(25);
  }
  throw new Error("Chat fixture timed out.");
}

export async function chatFixture(provider?: Provider) {
  const root = await mkdtemp(join(tmpdir(), "bestgen-chat-narration-"));
  const state = join(root, "state");
  const folder = join(root, "project");
  const portFile = join(state, "test-port");
  const sessions: Session[] = [];
  let action: TurnAction | undefined;
  let error: unknown;
  const gateway = Bun.serve<SocketState>({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request, server) {
      const { pathname } = new URL(request.url);
      if (pathname.startsWith("/provider/")) {
        return provider
          ? provider(request)
          : new Response("Unexpected provider call.", { status: 501 });
      }
      if (pathname === "/v1/meta") return Response.json({});
      if (pathname === "/v1/sessions") {
        if (request.method === "GET") return Response.json({ sessions });
        const { cwd, profile } = (await request.json()) as { cwd: string; profile: string };
        const session = { id: String(sessions.length + 1), cwd, profile, conversation: 0 };
        sessions.push(session);
        return Response.json({ session });
      }
      if (
        pathname.endsWith("/ws") &&
        server.upgrade(request, { data: { seq: 0, interrupted() {} } })
      )
        return;
      return new Response("Unexpected WorkerDeck request " + pathname, { status: 404 });
    },
    websocket: {
      open(socket) {
        socket.send(JSON.stringify({ type: "attached" }));
      },
      async message(socket, message) {
        const frame = JSON.parse(String(message));
        if (frame.type === "interrupt") {
          socket.data.interrupted();
          return;
        }
        if (frame.type !== "user_message") return;
        socket.send(JSON.stringify({ type: "ack", clientId: frame.clientId }));
        const interrupted = Promise.withResolvers<void>();
        socket.data.interrupted = interrupted.resolve;
        error = undefined;
        try {
          const helper = /(?:["'])(\.bestgen-voice-[a-f0-9-]+[\\/]narration\.mjs)(?:["'])/.exec(
            frame.text,
          )?.[1];
          const workspace = sessions.at(-1)!.cwd;
          const current = action;
          action = undefined;
          if (!current) throw new Error("No action queued for WorkerDeck fixture.");
          await current({
            workspace,
            interrupted: interrupted.promise,
            async voice<T>(input: object) {
              if (!helper) throw new Error("Prompt does not contain the narration helper.");
              const inputPath = join(workspace, ".bestgen-test-request.json");
              await Bun.write(inputPath, JSON.stringify(input));
              const command = Bun.spawn([process.execPath, helper, inputPath], {
                cwd: workspace,
                stdout: "pipe",
                stderr: "pipe",
                timeout: 5000,
              });
              const [output, stderr] = await Promise.all([
                new Response(command.stdout).text(),
                new Response(command.stderr).text(),
                command.exited,
              ]);
              if (!output) throw new Error(stderr || "Narration helper did not return JSON.");
              return JSON.parse(output) as T;
            },
          });
        } catch (problem) {
          error = problem;
        } finally {
          socket.send(
            JSON.stringify({
              type: "event",
              event: {
                type: "turn_result",
                seq: ++socket.data.seq,
                ts: Date.now(),
                isError: Boolean(error),
                errors: error ? [String(error)] : undefined,
                result: "Готово",
                durationMs: 1,
                totalCostUsd: 0,
              },
            }),
          );
        }
      },
    },
  });
  let child: ReturnType<typeof launch> | undefined;
  let base: string;
  let projectId: string;
  function launch() {
    return Bun.spawn(
      [process.execPath, "--no-env-file", join(import.meta.dir, "agent-chat-test-server.ts")],
      {
        env: {
          ...process.env,
          BESTGEN_STATE_DIR: state,
          BESTGEN_WORKERDECK_PORT: String(gateway.port),
          BESTGEN_USE_INSTALLED_AGENTS: "0",
          BESTGEN_CODEX_PATH: join(root, "missing-codex"),
          GEMINI_API_KEY: "fixture-gemini-key",
          ROUTERAI_API_KEY: "fixture-routerai-key",
          POLZA_API_KEY: "fixture-polza-key",
        },
        stdout: "ignore",
        stderr: "inherit",
      },
    );
  }
  async function stop() {
    if (!child) return;
    child.kill();
    await child.exited;
    child = undefined;
  }
  async function start() {
    await rm(portFile, { force: true });
    child = launch();
    const port = await waitFor(async () => {
      if (child?.exitCode !== null) throw new Error("Chat test server stopped before listening.");
      const port = await Bun.file(portFile)
        .text()
        .catch(() => undefined);
      return port || undefined;
    });
    base = `http://127.0.0.1:${port}`;
  }
  async function request(path: string, input?: unknown, method = "POST") {
    const response = await fetch(
      base + path,
      input === undefined
        ? undefined
        : {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input),
          },
    );
    const text = await response.text();
    if (!response.ok) throw new Error(`${response.status} ${path}: ${text}`);
    return JSON.parse(text);
  }
  async function open() {
    const project = await request("/projects/open", { folder });
    projectId = project.projectId;
    return project as { projectId: string; folder: string; revision: string };
  }
  async function close() {
    await stop();
    await gateway.stop(true);
    await rm(root, { force: true, recursive: true, maxRetries: 2 });
  }
  try {
    await Bun.write(join(folder, "index.html"), '<main data-composition-id="main"></main>');
    await start();
    await open();
  } catch (failure) {
    await close();
    throw failure;
  }
  const chat = () => request(`/projects/${projectId}/chat/codex`) as Promise<ChatState>;
  return {
    folder,
    get projectId() {
      return projectId;
    },
    request,
    open,
    chat,
    async send(text: string, run: TurnAction) {
      action = run;
      return request(`/projects/${projectId}/chat/codex/send`, { text });
    },
    async waitForIdle() {
      const response = await waitFor(async () => {
        const result = await chat();
        return result.running ? undefined : result;
      });
      if (error) throw error;
      return response;
    },
    interrupt() {
      return request(`/projects/${projectId}/chat/codex/interrupt`, {});
    },
    undo(turn: string, force = false) {
      return request(`/projects/${projectId}/chat/codex/undo`, { turn, force });
    },
    async restart() {
      await stop();
      await start();
      return open();
    },
    close,
  };
}
