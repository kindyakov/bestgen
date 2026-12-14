import { logger } from "@bestgen/logging";
import { api } from "./api";
import { codexCatalog } from "./features/agent-turns/session/codex-catalog";

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.BESTGEN_API_PORT ?? 4310),
  fetch: api.fetch,
});
logger("server").info({ port: server.port, bun: Bun.version }, "server.listening");
void codexCatalog();
