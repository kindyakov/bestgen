import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

type Mode = "text" | "express" | "direct";
const modes = Bun.argv.slice(2) as Mode[];
if (modes.some((mode) => !["text", "express", "direct"].includes(mode))) {
  throw new Error("Usage: bun run.ts [text] [express] [direct]");
}
const checkout = resolve(process.env.BESTGEN_METRICS_CHECKOUT ?? process.cwd());
const fromCheckout = (path: string) => pathToFileURL(join(checkout, path)).href;
const { catalog } = await import(fromCheckout("packages/interactive-chat/src/catalog.ts"));
const {
  A2uiGenerator,
  CatalogConfig,
  DirectJsonFormatFactory,
  ExpressFormatFactory,
  SkillGenerator,
  validatePayload,
} = await import(fromCheckout("apps/server/node_modules/@a2ui/agent/src/index.js"));
const { firstPrompt, replyPrompt } = await import(fromCheckout("experiments/a2ui/prompts.ts"));

const formats = {
  express: new ExpressFormatFactory({
    version: "1.0",
    allowedMessages: ["createSurface", "updateComponents", "updateDataModel"],
  }),
  direct: new DirectJsonFormatFactory(),
};
if (catalog.components.size !== 32)
  throw new Error(
    JSON.stringify({ size: catalog.components.size, components: [...catalog.components.keys()] }),
  );
const generator = new A2uiGenerator([new CatalogConfig(catalog)]);
const capabilities = { "1.0": { supportedCatalogIds: [catalog.id] } };
const guide = Object.fromEntries(
  Object.entries(formats).map(([format, factory]) => [
    format,
    new SkillGenerator(factory.createFormat([catalog]))
      .generateSkill({ name: "bestgen-concepts-" + format })
      .toMarkdown(),
  ]),
);
const choices = ["glacier", "ink", "sunlight"];
const choice = "ink";
const comment = "Добавьте крупные подписи.";
const basePrompt = firstPrompt("text").replace(/ Используй обычный текст\.$/, "");
const inputPath = ".bestgen-a2ui/input.txt";
const helper = "bun .bestgen-a2ui/publish.mjs";
const writeAndPublish =
  "Запиши блок в " + inputPath + " и вызови " + helper + " " + inputPath + ". ";
function first(mode: Mode) {
  if (mode === "text") return firstPrompt(mode);
  return (
    basePrompt +
    " Покажи выбор интерактивной карточкой A2UI. Прочитай полную справку командой " +
    helper +
    " --help. Используй " +
    (mode === "express" ? "A2UI Express" : "A2UI Direct JSON") +
    ", включая внешние теги из справки. " +
    "Создай одну поверхность concepts, компонент root, три описания Text, RadioGroup, TextArea и кнопку отправки. " +
    "Для RadioGroup используй value с привязкой /choice (строка), для TextArea — value с привязкой /comment. " +
    "Инициализируй оба поля пустыми строками. Действие кнопки select с непустым userMessage и контекстом " +
    "{choice: привязка /choice, comment: привязка /comment}. " +
    "Добавь в карточку Text с ID status для результата после ответа. " +
    writeAndPublish +
    "Если сервер отклоняет, исправь и повтори. Заверши ход кратким ответом."
  );
}
function second(mode: Mode) {
  const task = replyPrompt("text", choice, comment);
  if (mode === "text") return task;
  return (
    task +
    " Обнови текст компонента status существующей поверхности concepts, сохрани прочие узлы. " +
    (mode === "express"
      ? 'Используй surface("concepts", update=true). '
      : "Используй updateComponents. ") +
    writeAndPublish +
    "Если сервер отклоняет, исправь и повтори. Дай также обычный текстовый ответ."
  );
}

const model = "gpt-5.6-luna";
const reasoningEffort = "low";
const apiPort = Number(process.env.BESTGEN_METRICS_API_PORT ?? 13830);
const gatewayPort = Number(process.env.BESTGEN_METRICS_GATEWAY_PORT ?? 13832);
const studioPort = Number(process.env.BESTGEN_METRICS_STUDIO_PORT ?? 13831);
const output = await mkdtemp(join(process.env.BESTGEN_METRICS_TMP ?? tmpdir(), "a2ui73-metrics-"));
const state = join(output, "state");
const binary =
  process.env.BESTGEN_CODEX_PATH ??
  join(
    process.env.APPDATA!,
    "npm/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe",
  );
const version = Bun.spawnSync([binary, "--version"], { stdout: "pipe", stderr: "ignore" })
  .stdout.toString()
  .trim();
if (!version.includes("0.177.1"))
  throw new Error("Expected the same Codex CLI as #66, got " + version);
const guideBytes = Object.fromEntries(
  Object.entries(guide).map(([mode, help]) => [mode, Buffer.byteLength(help)]),
);
console.log(
  JSON.stringify({
    output,
    model,
    reasoningEffort,
    version,
    bun: Bun.version,
    guideBytes,
    components: [...catalog.components.keys()],
  }),
);
for (const [mode, help] of Object.entries(guide))
  await Bun.write(join(output, mode + "-help.md"), help);
if (process.env.BESTGEN_METRICS_GUIDES_ONLY === "1") process.exit(0);

// See experiments/a2ui/trial.ts. The server owns the real WorkerDeck process.
for (const port of [apiPort, studioPort, gatewayPort]) {
  const test = Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response() });
  await test.stop(true);
}
Object.assign(process.env, {
  BESTGEN_STATE_DIR: state,
  BESTGEN_USE_INSTALLED_AGENTS: "1",
  BESTGEN_CODEX_PATH: binary,
  BESTGEN_API_PORT: String(apiPort),
  BESTGEN_STUDIO_PORT: String(studioPort),
  BESTGEN_STUDIO_ORIGIN: "http://127.0.0.1:" + studioPort,
  BESTGEN_WORKERDECK_PORT: String(gatewayPort),
  GEMINI_API_KEY: "",
  ROUTERAI_API_KEY: "",
  POLZA_API_KEY: "",
});
const { agentWorkspace, workerDeck } = await import(
  fromCheckout("packages/workerdeck/src/gateway.ts")
);
const serverLog = join(output, "server.log");
const server = Bun.spawn([process.execPath, "--no-env-file", "apps/server/src/index.ts"], {
  cwd: checkout,
  env: process.env,
  stdout: Bun.file(serverLog),
  stderr: "inherit",
  windowsHide: true,
});
console.log("SERVER", server.pid);
const results = [];

async function api(path: string, body?: object) {
  const response = await fetch("http://127.0.0.1:" + apiPort + path, {
    signal: AbortSignal.timeout(25_000),
    ...(body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(path + " " + response.status + " " + JSON.stringify(result));
  return result;
}
async function fileDigests(folder: string) {
  const items = (await readdir(folder, { withFileTypes: true, recursive: true })).filter((item) =>
    item.isFile(),
  );
  const files = await Promise.all(
    items.map(async (item) => {
      const path = join(item.parentPath, item.name);
      const digest = new Bun.CryptoHasher("sha256")
        .update(await Bun.file(path).bytes())
        .digest("hex");
      return [path, digest];
    }),
  );
  return JSON.stringify(files.sort());
}
async function benchmark(mode: Mode) {
  const trial = join(output, mode);
  const folder = join(trial, "water-travel");
  await mkdir(folder, { recursive: true });
  const { projectId } = await api("/projects/open", { folder });
  const initialDigest = await fileDigests(folder);
  const workspace = agentWorkspace(projectId, "codex");
  const projectPath = "/projects/" + projectId + "/chat/codex";
  const directory = join(workspace, ".bestgen-a2ui");
  const wire: any[] = [];
  const attempts: ({ turn: number } & ({ messages: number } | { error: string }))[] = [];
  const guideReads: { turn: number; bytes: number }[] = [];
  let attemptNumber = 0;
  let activeTurn = 0;
  const prompts = [first(mode), second(mode)];
  await Bun.write(join(trial, "prompts.json"), JSON.stringify(prompts, null, 2));
  if (mode !== "text") {
    await mkdir(directory, { recursive: true });
    const publisher = await Bun.file(join(checkout, "experiments/a2ui/publish.mjs")).text();
    // Mark help invocations so actual guide loads can be counted independently of stdout.
    await Bun.write(
      join(directory, "publish.mjs"),
      publisher.replace(
        'if (input === "--help") {',
        'if (input === "--help") {\n  await Bun.write(new URL(randomUUID() + ".guide", import.meta.url), "read");',
      ),
    );
    await Bun.write(join(directory, "HELP.md"), guide[mode]);
  }

  function publish(source: string) {
    if (mode === "text") throw new Error("Invalid text publication");
    const processor = generator.createProcessor(capabilities, formats[mode]);
    const parserState = processor.createState();
    if (wire.length > 0) parserState.apply(wire);
    const incoming = processor
      .parseResponse(source, { state: parserState })
      .flatMap((part: any) => (part.type === "a2ui" ? part.a2ui : []));
    if (!incoming.length)
      throw new Error(
        "Missing A2UI message; use the literal opening and closing tags from the guide.",
      );
    validatePayload([catalog], incoming);
    const allowed = new Set(
      activeTurn === 1
        ? ["createSurface", "updateComponents", "updateDataModel"]
        : ["updateComponents"],
    );
    for (const message of incoming) {
      const field = Object.keys(message).find((key) => key !== "version");
      if (!field || !allowed.has(field) || message[field].surfaceId !== "concepts") {
        throw new Error("Publish only the requested operations for surface concepts.");
      }
    }
    wire.push(...incoming);
    return incoming.length;
  }

  async function scan() {
    if (mode === "text") return;
    for (const name of await readdir(directory)) {
      if (/^[\da-f-]{36}\.guide$/.test(name)) {
        guideReads.push({ turn: activeTurn, bytes: guideBytes[mode]! });
        await rm(join(directory, name));
        continue;
      }
      if (!/^[\da-f-]{36}\.request$/.test(name)) continue;
      const path = join(directory, name);
      const processing = path + ".working";
      await rename(path, processing);
      let result: { messages: number } | { error: string };
      try {
        const source = await Bun.file(processing).text();
        await Bun.write(join(trial, "publication-" + ++attemptNumber + ".txt"), source);
        result = { messages: publish(source) };
      } catch (error) {
        result = { error: error instanceof Error ? error.message : String(error) };
      } finally {
        await rm(processing, { force: true });
      }
      attempts.push({ turn: activeTurn, ...result });
      console.log(mode, "publication", attemptNumber, JSON.stringify(result));
      const receipt = join(directory, name.replace(".request", ".receipt"));
      await Bun.write(receipt + ".tmp", JSON.stringify(result));
      await rename(receipt + ".tmp", receipt);
    }
  }

  async function session() {
    const item = (await (await workerDeck()).listSessions()).find(
      ({ cwd, profile }: { cwd: string; profile: string }) =>
        profile === "codex" && cwd.toLowerCase() === workspace.toLowerCase(),
    );
    if (!item) throw new Error("Missing WorkerDeck Codex session");
    return {
      id: item.id,
      thread: item.sdkSessionId,
      turns: item.numTurns,
      usage: item.usageByModel,
    };
  }

  async function turn(text: string) {
    activeTurn++;
    const started = performance.now();
    await api(projectPath + "/send", { text, model, reasoningEffort });
    const deadline = Date.now() + 240_000;
    while (Date.now() < deadline) {
      await scan();
      const chat = await api(projectPath);
      if (
        !chat.running &&
        (chat.messages.some((item: any) => item.kind === "result") || chat.error || chat.issue)
      ) {
        const elapsedMs = Math.round(performance.now() - started);
        await Bun.write(join(trial, "chat-" + activeTurn + ".json"), JSON.stringify(chat, null, 2));
        if (chat.error || chat.issue) throw new Error(chat.error ?? chat.issue);
        return { chat, elapsedMs };
      }
      await Bun.sleep(125);
    }
    await api(projectPath + "/interrupt", {}).catch(() => undefined);
    throw new Error("Timed out waiting for Codex turn " + activeTurn);
  }

  const before = await turn(prompts[0]);
  const firstSession = await session();
  const firstFinal = before.chat.messages.findLast((item: any) => item.role === "agent")?.text;
  const firstPublications = structuredClone(wire);
  console.log(
    mode,
    "first",
    JSON.stringify({ elapsedMs: before.elapsedMs, session: firstSession, firstFinal }),
  );
  const after = await turn(prompts[1]);
  const lastSession = await session();
  const final = after.chat.messages
    .slice(before.chat.messages.length)
    .findLast((item: any) => item.role === "agent")?.text;
  const status = wire
    .flatMap((message) => message.updateComponents?.components ?? [])
    .findLast((node: any) => node.id === "status")?.text;
  const nodes = firstPublications.flatMap(
    (message) => message.createSurface?.components ?? message.updateComponents?.components ?? [],
  );
  const firstChoices = nodes
    .find((node) => node.component === "RadioGroup")
    ?.options?.map((option: any) => option.value);
  const evidence = {
    finalExact: final?.includes(choice) && final.includes(comment),
    firstAnswerComplete:
      mode === "text"
        ? choices.every((id) => firstFinal?.includes(id))
        : !!firstChoices &&
          choices.every((id) => firstChoices.includes(id)) &&
          firstChoices.length === 3 &&
          nodes.some((node) => node.id === "status"),
    statusExact: mode === "text" ? null : status?.includes(choice) && status.includes(comment),
    sameSession:
      firstSession.id === lastSession.id &&
      !!lastSession.thread &&
      firstSession.thread === lastSession.thread,
    projectUnchanged: initialDigest === (await fileDigests(folder)),
  };
  return {
    mode,
    projectId,
    firstMs: before.elapsedMs,
    replyMs: after.elapsedMs,
    firstSession,
    lastSession,
    guideReads,
    attempts,
    wire,
    final,
    status,
    evidence,
  };
}

try {
  const deadline = Date.now() + 30_000;
  while (!(await api("/health").catch(() => undefined))) {
    if (Date.now() > deadline || server.exitCode !== null)
      throw new Error("Bestgen server did not start");
    await Bun.sleep(250);
  }
  for (const mode of modes.length ? modes : (["text", "express", "direct"] as const)) {
    try {
      const result = await benchmark(mode);
      results.push(result);
      const { wire: _wire, ...summary } = result;
      console.log(JSON.stringify(summary));
    } catch (error) {
      console.error(mode, error);
      results.push({ mode, error: String(error) });
      process.exitCode = 1;
    }
    await Bun.write(join(output, "results.json"), JSON.stringify(results, null, 2));
  }
} finally {
  await Bun.spawn(["taskkill.exe", "/PID", String(server.pid), "/T", "/F"], {
    stdout: "ignore",
    stderr: "ignore",
    windowsHide: true,
  }).exited;
  if (server.exitCode === null) server.kill();
  await server.exited;
}
