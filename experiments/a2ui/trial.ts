import { randomUUID } from "node:crypto";
import { copyFile, lstat, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { agentWorkspace, workerDeck } from "../../packages/workerdeck/src/gateway";
import { catalogHelp, publisher, type Format } from "./protocol";
import { firstPrompt, replyPrompt } from "./prompts";

const bestgen = "http://127.0.0.1:" + (process.env.BESTGEN_API_PORT ?? "14310");
const studioOrigin = "http://127.0.0.1:" + (process.env.BESTGEN_STUDIO_PORT ?? "13030");
const stateDir = process.env.BESTGEN_STATE_DIR;
if (!stateDir || !process.env.BESTGEN_WORKERDECK_PORT)
  throw new Error("Set isolated BESTGEN_STATE_DIR and BESTGEN_WORKERDECK_PORT");
const experiment = Bun.env.BESTGEN_A2UI_PORT ?? "14313";
const model = process.env.BESTGEN_A2UI_MODEL ?? "gpt-5.6-luna";
const reasoningEffort = "low";
type Mode = "text" | Format;
type Publication = ReturnType<ReturnType<typeof publisher>>;
type Chat = { running?: boolean; issue?: string; messages: { role?: string; text?: string }[] };

async function api<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(bestgen + path, {
    signal: AbortSignal.timeout(15_000),
    ...(body && {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(`Bestgen ${response.status}: ${result.message ?? path}`);
  return result;
}

class Trial {
  readonly messages: Publication = [];
  readonly attempts: { ms: number; messages?: number; error?: string }[] = [];
  readonly publish: ReturnType<typeof publisher> | undefined;
  readonly started = performance.now();
  readonly room: string;
  busy = false;
  queue?: string;
  queueError?: string;
  private constructor(
    readonly mode: Mode,
    readonly projectId: string,
    readonly workspace: string,
  ) {
    this.room = `/projects/${projectId}/chat/codex`;
    this.publish = mode === "text" ? undefined : publisher(mode);
  }

  static async create(mode: Mode) {
    const folder = join(stateDir!, "a2ui-projects", randomUUID());
    await mkdir(folder, { recursive: true });
    const project = await api<{ projectId: string }>("/projects/open", { folder });
    const workspace = agentWorkspace(project.projectId, "codex");
    const trial = new Trial(mode, project.projectId, workspace);
    if (mode !== "text") {
      const bridge = join(workspace, ".bestgen-a2ui");
      await mkdir(bridge, { recursive: true });
      await copyFile(join(import.meta.dir, "publish.mjs"), join(bridge, "publish.mjs"));
      await Bun.write(join(bridge, "HELP.md"), catalogHelp(mode));
    }
    return trial;
  }

  async scan() {
    if (!this.publish || !this.busy) return;
    const directory = join(this.workspace, ".bestgen-a2ui");
    if (!(await lstat(directory)).isDirectory()) throw new Error("A2UI directory was replaced");
    for (const name of await readdir(directory)) {
      if (!/^[\da-f-]{36}\.request$/.test(name)) continue;
      const path = join(directory, name);
      const processing = path + ".working";
      await rename(path, processing);
      let result: { messages: number } | { error: string };
      try {
        const info = await lstat(processing);
        if (!info.isFile() || info.size > 65536) throw new Error("Invalid publication file");
        const messages = this.publish(await Bun.file(processing).text());
        this.messages.push(...messages);
        result = { messages: messages.length };
      } catch (error) {
        result = { error: error instanceof Error ? error.message : String(error) };
      } finally {
        await rm(processing, { force: true });
      }
      this.attempts.push({ ms: Math.round(performance.now() - this.started), ...result });
      const receipt = join(directory, name.replace(".request", ".receipt"));
      await Bun.write(receipt + ".tmp", JSON.stringify(result));
      await rename(receipt + ".tmp", receipt);
    }
  }

  async send(text: string) {
    if (this.busy) throw new Error("This experiment already has a running turn");
    this.busy = true;
    let completed = false;
    try {
      await api(this.room + "/send", { text, model, reasoningEffort });
      const deadline = Date.now() + 120_000;
      let state: Chat;
      do {
        await this.scan();
        state = await api<Chat>(this.room);
        if (state.issue) throw new Error(state.issue);
        if (!state.running) {
          completed = true;
          return state;
        }
        await Bun.sleep(200);
      } while (Date.now() < deadline);
      await api(this.room + "/interrupt", {});
      throw new Error("Codex did not finish in 120 seconds");
    } finally {
      this.busy = false;
      if (completed && this.queue) {
        const next = this.queue;
        this.queue = undefined;
        void this.send(next).catch((error: unknown) => {
          this.queueError = error instanceof Error ? error.message : String(error);
        });
      }
    }
  }

  async session() {
    return (await (await workerDeck()).listSessions()).find(
      ({ cwd, profile }) =>
        profile === "codex" && cwd.toLowerCase() === this.workspace.toLowerCase(),
    );
  }

  async steer(text: string) {
    const session = await this.session();
    if (!this.busy || session?.status !== "running")
      throw new Error("WorkerDeck has no running Codex turn to steer");
    const handle = (await workerDeck()).attach(session.id, { afterSeq: 0 });
    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("WorkerDeck attach timed out")), 5_000);
        handle.on("attached", () => {
          clearTimeout(timeout);
          handle.send(text);
          resolve();
        });
      });
      // Keep the handle long enough for the local socket to deliver the prompt.
      await Bun.sleep(400);
    } finally {
      handle.detach();
    }
  }

  async read() {
    const session = await this.session();
    const chat = await api<Chat>(this.room);
    return {
      busy: this.busy,
      queue: this.queue,
      queueError: this.queueError,
      chat,
      messages: this.messages,
      attempts: this.attempts,
      sessionId: session?.id,
      threadId: session?.sdkSessionId,
      usage: session?.usageByModel,
      turns: session?.numTurns,
      workerDeckStatus: session?.status,
      model,
      reasoningEffort,
      milliseconds: Math.round(performance.now() - this.started),
    };
  }
}

const trials = new Map<string, Trial>();
const respond = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "access-control-allow-origin": studioOrigin } });

Bun.serve({
  hostname: "127.0.0.1",
  port: Number(experiment),
  idleTimeout: 130,
  async fetch(request) {
    const origin = request.headers.get("origin");
    if (origin && origin !== studioOrigin) return respond(null, 403);
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "access-control-allow-origin": studioOrigin,
          "access-control-allow-methods": "GET, POST, DELETE",
          "access-control-allow-headers": "content-type",
        },
      });
    }
    try {
      const [id, action] = new URL(request.url).pathname.split("/").filter(Boolean);
      if (request.method === "POST" && id === "trials" && !action) {
        const { mode } = (await request.json()) as { mode: Mode };
        if (!["express", "direct", "text"].includes(mode)) throw new Error("Unknown mode");
        const trial = await Trial.create(mode);
        const id = randomUUID();
        trials.set(id, trial);
        return respond({ id });
      }
      const trial = id && trials.get(id);
      if (!trial) return respond({ error: "Unknown trial" }, 404);
      if (request.method === "GET" && !action) return respond(await trial.read());
      if (request.method === "POST" && action === "probe" && trial.mode === "text") {
        await trial.send(
          'Это синтетическая проверка уточнений. Выполни один раз команду bun -e "await Bun.sleep(8000)" для локальной паузы. После команды ответь PROBE-END и учти поступившее уточнение. Файлы не меняй.',
        );
        return respond(await trial.read());
      }
      if (request.method === "POST" && action === "start") {
        await trial.send(firstPrompt(trial.mode));
        return respond(await trial.read());
      }
      if (request.method === "POST" && action === "reply") {
        const { choice, comment } = (await request.json()) as { choice: string; comment: string };
        await trial.send(replyPrompt(trial.mode, choice, comment));
        return respond(await trial.read());
      }
      if (request.method === "POST" && action === "steer") {
        await trial.steer("Уточнение автора. В финальном ответе добавь маркер STEER-OK.");
        return respond({ sent: true });
      }
      if (request.method === "POST" && action === "queue") {
        if (!trial.busy || trial.queue)
          throw new Error("Can only queue one instruction during a turn");
        trial.queue = "Уточнение автора. В финальном ответе добавь маркер QUEUE-SENT.";
        return respond({ queued: true });
      }
      if (request.method === "DELETE" && action === "queue") {
        trial.queue = undefined;
        return respond({ cancelled: true });
      }
      return respond({ error: "Unknown action" }, 404);
    } catch (error) {
      return respond({ error: error instanceof Error ? error.message : String(error) }, 422);
    }
  },
});
console.log(`A2UI #66 on http://127.0.0.1:${experiment}`);
