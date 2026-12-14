import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const threadId = "019a6581-1671-70ad-9a01-c314dbb88333";
const send = (body: object) => process.stdout.write(JSON.stringify(body) + "\n");
const thread = { id: threadId, turns: [], cwd: process.cwd(), modelProvider: "openai" };

if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.177.1\n");
  process.exit(0);
}

for await (const line of console) {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) continue;
  if (method === "turn/start" || method === "thread/compact/start") {
    if (params.threadId !== threadId) throw new Error("Wrong Codex thread");
    appendFileSync(join(process.cwd(), "requests"), method + "\n");
    const compact = method === "thread/compact/start";
    const turn = { id: compact ? "compaction" : "regular", status: "inProgress", items: [] };
    const event = (method: string, fields: object) =>
      send({ method, params: { threadId, turnId: turn.id, ...fields } });
    send({ id, result: compact ? {} : { turn } });
    event("turn/started", { turn });
    if (compact) {
      const item = { id: "compacted", type: "contextCompaction" };
      event("item/started", { item });
      event("item/completed", { item });
    } else {
      while (!existsSync(join(process.cwd(), "release-turn"))) await Bun.sleep(20);
    }
    event("turn/completed", { turn: { ...turn, status: "completed" } });
  } else {
    const result =
      method === "initialize"
        ? { userAgent: "codex/0.177.1" }
        : method.startsWith("thread/")
          ? { thread, model: "gpt-test", modelProvider: "openai" }
          : { data: [], account: { type: "apiKey" }, requiresOpenaiAuth: false };
    send({ id, result });
  }
}
