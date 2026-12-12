import { childEnvironment } from "../../../../../scripts/child-env";
import { codexBinary } from "@bestgen/workerdeck";
import { z } from "zod";

const page = z.object({
  data: z.array(
    z.object({
      id: z.string().min(1),
      displayName: z.string().min(1),
      isDefault: z.boolean().optional(),
      hidden: z.boolean().optional(),
      supportedReasoningEfforts: z.array(z.object({ reasoningEffort: z.string().min(1) })),
    }),
  ),
  nextCursor: z.string().nullish(),
});

export async function queryModels(lines: AsyncIterable<string>, send: (message: object) => void) {
  send({
    id: 1,
    method: "initialize",
    params: { clientInfo: { name: "bestgen", version: "1.0.0" } },
  });
  const models = new Map<
    string,
    { value: string; displayName: string; reasoningEfforts: string[] }
  >();
  let defaultModel: string | undefined;
  let id = 1;
  const cursors = new Set<string>();
  for await (const line of lines) {
    const response = JSON.parse(line);
    if (response.method || response.id !== id) continue;
    if (response.error || !response.result) return;
    if (id === 1) {
      send({ method: "initialized" });
      send({ id: ++id, method: "model/list", params: { includeHidden: false } });
      continue;
    }
    const { data, nextCursor } = page.parse(response.result);
    for (const item of data) {
      if (item.hidden) continue;
      models.set(item.id, {
        value: item.id,
        displayName: item.displayName,
        reasoningEfforts: item.supportedReasoningEfforts.map((e) => e.reasoningEffort),
      });
      if (item.isDefault) defaultModel = item.id;
    }
    if (!nextCursor) {
      if (models.size)
        return {
          models: [...models.values()],
          defaultModel: defaultModel ?? models.keys().next().value!,
        };
      return;
    }
    if (cursors.has(nextCursor)) return;
    cursors.add(nextCursor);
    send({ id: ++id, method: "model/list", params: { includeHidden: false, cursor: nextCursor } });
  }
}

export async function loadModels(executable: string | undefined, timeout = 8000) {
  if (!executable) return;
  const env = childEnvironment();
  try {
    const child = Bun.spawn([executable, "app-server"], {
      env,
      stdin: "pipe",
      stdout: "pipe",
      stderr: "ignore",
      windowsHide: true,
      timeout,
    });
    try {
      return await queryModels(readLines(child.stdout), (message) => {
        child.stdin.write(JSON.stringify(message) + "\n");
        child.stdin.flush();
      });
    } finally {
      child.kill();
      await child.exited;
    }
  } catch {
    return;
  }
}

async function* readLines(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of stream) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) if (line.trim()) yield line;
  }
}

// One discovery per Studio server, shared by the picker and turn validation.
let catalog: ReturnType<typeof loadModels> | undefined;
export function codexCatalog() {
  return (catalog ??= loadModels(codexBinary()).catch(() => undefined));
}

export function sessionModel(live: Awaited<ReturnType<typeof loadModels>>, saved?: string) {
  if (!live || live.models.some((item) => item.value === saved)) return saved;
  return live.defaultModel;
}

// WorkerDeck's REST patch persists settings. The attached runner receives its
// changes on the same ordered socket as the next prompt.
export function applyCodexSettings(
  handle: { setModel(model: string): void; setEffort(effort?: string): void },
  model?: string,
  effort?: string | null,
) {
  if (model) handle.setModel(model);
  if (effort !== undefined) handle.setEffort(effort ?? undefined);
}
