import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatState } from "@bestgen/workerdeck/chat";

type Session = {
  id: string;
  sdkSessionId?: string;
  cwd: string;
  profile: string;
  conversation: number;
  status: "idle" | "running";
};
type Turn = {
  workspace: string;
  prompt: string;
  conversation: number;
  sessionId: string;
  interrupted: Promise<void>;
  ask(request: { id: string; input: object; expiresAt?: number }): Promise<unknown>;
  emit(event: { type: string; [key: string]: unknown }): void;
  voice<T>(input: object): Promise<T>;
};
type TurnAction = (turn: Turn) => Promise<void>;
type Provider = (request: Request) => Response | Promise<Response>;
type SocketState = { session: Session; seq: number; interrupted: () => void };

async function waitFor<T>(read: () => Promise<T | undefined>) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const value = await read();
    if (value !== undefined) return value;
    await Bun.sleep(25);
  }
  throw new Error("Chat fixture timed out.");
}

export async function chatFixture(
  provider?: Provider,
  composition = '<main data-composition-id="main"></main>',
  prefix = "bestgen-chat-narration-",
) {
  const root = await mkdtemp(join(tmpdir(), prefix));
  const state = join(root, "state");
  const folder = join(root, "project");
  const portFile = join(state, "test-port");
  const sessions: Session[] = [];
  let nextSessionId = 0;
  const questions = new Map<string, (answer: unknown) => void>();
  let canClearContext = true;
  let canCompactContext = true;
  let canSteer = true;
  let attachedConversation: number | undefined;
  let replacementAttachment: number | undefined;
  let sessionsAvailable = true;
  let clearRefusal: string | undefined;
  let refusePrompt = false;
  let steer: ((text: string) => Promise<"delivered" | "unavailable" | "unknown">) | undefined;
  let action: TurnAction | undefined;
  let finalUsage: ChatState["contextUsage"];
  let afterTurnResult: (() => void) | undefined;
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
      if (pathname === "/v1/profiles/codex")
        return Response.json({
          profile: {
            capabilities: {
              clearContext: canClearContext,
              ...(canCompactContext && { compactContext: true }),
              attachments: [],
            },
          },
        });
      if (pathname === "/v1/sessions") {
        if (request.method === "GET")
          return sessionsAvailable
            ? Response.json({ sessions })
            : Response.json({ error: "WorkerDeck is unavailable." }, { status: 503 });
        const { cwd, profile } = (await request.json()) as { cwd: string; profile: string };
        const session: Session = {
          id: String(++nextSessionId),
          cwd,
          profile,
          conversation: 1,
          status: "idle",
        };
        sessions.push(session);
        return Response.json({ session });
      }
      const session = sessions.find(({ id }) => pathname.startsWith(`/v1/sessions/${id}/`));
      if (request.method === "POST" && session && pathname.endsWith("/conversations")) {
        const { expectedGeneration } = (await request.json()) as { expectedGeneration: number };
        if (clearRefusal || expectedGeneration !== session.conversation)
          return Response.json({ error: clearRefusal ?? "Conversation changed." }, { status: 409 });
        session.conversation++;
        delete session.sdkSessionId;
        return Response.json({ session, conversation: session.conversation });
      }
      const permission = /^\/v1\/sessions\/(\d+)\/permissions\/(.+)$/.exec(pathname);
      if (request.method === "POST" && session && permission) {
        const key = `${session.id}:${permission[2]}`;
        const resolve = questions.get(key);
        if (!resolve) return Response.json({ error: "Question expired." }, { status: 404 });
        const answer = await request.json();
        questions.delete(key);
        resolve(answer);
        return Response.json({ resolved: true });
      }
      if (pathname.endsWith("/ws") && session) {
        if (server.upgrade(request, { data: { session, seq: 0, interrupted() {} } })) return;
      }
      return new Response("Unexpected WorkerDeck request " + pathname, { status: 404 });
    },
    websocket: {
      open(socket) {
        const attach = (conversation = socket.data.session.conversation) =>
          socket.send(
            JSON.stringify({
              type: "attached",
              session: { ...socket.data.session, conversation },
              compactContext: canCompactContext,
              ...(canSteer && { steerOnly: true }),
            }),
          );
        attach(attachedConversation);
        if (replacementAttachment !== undefined) {
          attach(replacementAttachment);
          replacementAttachment = undefined;
        }
      },
      async message(socket, message) {
        const frame = JSON.parse(String(message));
        if (frame.type === "steer_only") {
          const outcome = (await steer?.(frame.text)) ?? "unavailable";
          socket.send(JSON.stringify({ type: "steer_result", id: frame.id, outcome }));
          return;
        }
        if (frame.type === "interrupt") {
          socket.data.interrupted();
          return;
        }
        if (frame.type === "permission_decision") {
          questions.get(`${socket.data.session.id}:${frame.requestId}`)?.({
            behavior: frame.behavior,
            message: frame.message,
          });
          return;
        }
        const compact = frame.type === "compact_context";
        if (!compact && frame.type !== "user_message") return;
        if (!compact && refusePrompt) {
          refusePrompt = false;
          socket.send(
            JSON.stringify({ type: "ack", clientId: frame.clientId, notDelivered: true }),
          );
          return;
        }
        const { session } = socket.data;
        const prompt = compact ? "/compact" : frame.text;
        session.sdkSessionId ??= `${session.id}:${session.conversation}`;
        socket.send(
          JSON.stringify(
            compact
              ? { type: "context_compaction_accepted" }
              : { type: "ack", clientId: frame.clientId },
          ),
        );
        const interrupted = Promise.withResolvers<void>();
        socket.data.interrupted = interrupted.resolve;
        const emit: Turn["emit"] = (event) =>
          socket.send(
            JSON.stringify({
              type: "event",
              event: { ...event, seq: ++socket.data.seq, ts: Date.now() },
            }),
          );
        error = undefined;
        try {
          const helper = /(?:["'])(\.bestgen-voice-[a-f0-9-]+[\\/]narration\.mjs)(?:["'])/.exec(
            prompt,
          )?.[1];
          const workspace = socket.data.session.cwd;
          const current = action;
          action = undefined;
          if (!current) throw new Error("No action queued for WorkerDeck fixture.");
          await current({
            workspace,
            prompt,
            conversation: socket.data.session.conversation,
            sessionId: session.id,
            interrupted: interrupted.promise,
            emit,
            async ask(request) {
              const { promise, resolve } = Promise.withResolvers<unknown>();
              const key = `${socket.data.session.id}:${request.id}`;
              questions.set(key, resolve);
              emit({
                type: "permission_requested",
                request: { toolName: "AskUserQuestion", toolUseId: "question-item", ...request },
              });
              try {
                const answer = await Promise.race([promise, interrupted.promise]);
                emit({ type: "permission_resolved", requestId: request.id, resolvedBy: "client" });
                return answer;
              } finally {
                questions.delete(key);
              }
            },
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
          emit({
            type: "turn_result",
            isError: Boolean(error),
            errors: error ? [String(error)] : undefined,
            result: "Готово",
            durationMs: 1,
            totalCostUsd: 0,
          });
          afterTurnResult?.();
          afterTurnResult = undefined;
          if (compact) {
            if (finalUsage) emit({ type: "context_usage", usage: finalUsage });
            emit({ type: "status_changed", status: "idle" });
          }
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
    await Bun.write(join(folder, "index.html"), composition);
    await start();
    await open();
  } catch (failure) {
    await close();
    throw failure;
  }
  const chat = () => request(`/projects/${projectId}/chat/codex`) as Promise<ChatState>;
  return {
    folder,
    state,
    get projectId() {
      return projectId;
    },
    setSessionStatus(status: Session["status"]) {
      sessions.at(-1)!.status = status;
    },
    loseSession() {
      sessions.pop();
    },
    setSessionsAvailable(value: boolean) {
      sessionsAvailable = value;
    },
    request,
    fetch: (path: string, init?: RequestInit) => fetch(base + path, init),
    open,
    chat,
    waitFor,
    setClearContextSupport(value: boolean) {
      canClearContext = value;
    },
    setCompactContextSupport(value: boolean) {
      canCompactContext = value;
    },
    setClearRefusal(value?: string) {
      clearRefusal = value;
    },
    onNextTurn(run: TurnAction) {
      action = run;
    },
    refuseNextPrompt() {
      refusePrompt = true;
    },
    setSteerSupport(value: boolean) {
      canSteer = value;
    },
    setAttachedConversation(value?: number) {
      attachedConversation = value;
    },
    replaceNextAttachment(value: number) {
      replacementAttachment = value;
    },
    onSteer(run: typeof steer) {
      steer = run;
    },
    nextTurnResult() {
      const result = Promise.withResolvers<void>();
      afterTurnResult = result.resolve;
      return result.promise;
    },
    async send(text: string, run: TurnAction) {
      action = run;
      return request(`/projects/${projectId}/chat/codex/send`, { text });
    },
    async compact(run: TurnAction, usage?: ChatState["contextUsage"], messageId?: string) {
      finalUsage = usage;
      action = run;
      return request(`/projects/${projectId}/chat/codex/compact`, { messageId });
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
