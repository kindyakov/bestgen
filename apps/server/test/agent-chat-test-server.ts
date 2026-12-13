import { join } from "node:path";
import { api } from "../src/api";

const port = process.env.BESTGEN_WORKERDECK_PORT;
const request = fetch;
globalThis.fetch = Object.assign(
  async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const original = new Request(input, init);
    const target = new URL(original.url);
    if (
      ["generativelanguage.googleapis.com", "routerai.ru", "polza.ai"].includes(target.hostname)
    ) {
      return request(
        new Request(
          `http://127.0.0.1:${port}/provider/${target.hostname}${target.pathname}${target.search}`,
          original,
        ),
      );
    }
    return request(input, init);
  },
  { preconnect: fetch.preconnect },
);

const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: api.fetch });
await Bun.write(join(process.env.BESTGEN_STATE_DIR!, "test-port"), String(server.port));
