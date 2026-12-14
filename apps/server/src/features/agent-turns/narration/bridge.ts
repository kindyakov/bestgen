import { lstat, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { errorKind, logger } from "@bestgen/logging";
import { z } from "zod";
import { createVoiceClips } from "../../narration/takes/voices";
import {
  agentNarration,
  narrationCommands,
  narrationInstructions,
  type AgentNarrationDraft,
} from "./commands";
import { writeProjectFile } from "../../projects/project-files";

const log = logger("agent-voice");
const requestFile = /^([a-f0-9-]{36})\.request\.json$/;
const requestLimit = 256 * 1024;
const lineRequest = z.strictObject({
  lines: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(200),
        text: z.string().trim().min(1),
        model: z.string().trim().min(1).max(200).optional(),
        voice: z.string().trim().min(1).max(200).optional(),
        instructions: z.string().trim().max(2000).optional(),
      }),
    )
    .min(1),
});

const requestSchema = z.union([
  z.strictObject({ settings: z.literal(true) }),
  z.strictObject({ variant: z.literal(true) }),
  lineRequest,
  narrationCommands,
]);

const script = `
import { randomUUID } from "node:crypto";
import { rename, rm } from "node:fs/promises";

const input = Bun.argv[2];
if (!input) {
  console.error("Укажи путь к JSON-файлу с массивом lines, --settings или --variant.");
  process.exit(1);
}
const id = randomUUID();
const request = new URL(id + ".request.json", import.meta.url);
const temporary = new URL(id + ".tmp", import.meta.url);
const response = new URL(id + ".response.json", import.meta.url);
try {
  if (input === "--settings") {
    await Bun.write(temporary, JSON.stringify({ settings: true }));
  } else if (input === "--variant") {
    await Bun.write(temporary, JSON.stringify({ variant: true }));
  } else if (input.startsWith("--")) {
    await Bun.write(temporary, JSON.stringify({ operation: input.slice(2) }));
  } else {
    const file = Bun.file(input);
    if (file.size > ${requestLimit}) throw new Error("Список реплик слишком большой. Раздели его на несколько запросов.");
    await Bun.write(temporary, await file.text());
  }
  await rename(temporary, request);
  const deadline = Date.now() + 12 * 60 * 1000;
  while (!(await Bun.file(response).exists())) {
    if (!(await Bun.file(import.meta.path).exists())) throw new Error("Запрос к агенту завершён.");
    if (Date.now() >= deadline) throw new Error("Bestgen не вернул результат озвучки вовремя.");
    await Bun.sleep(200);
  }
  const result = await Bun.file(response).json();
  console.log(JSON.stringify(result, null, 2));
  if (result.error || result.lines?.every(line => line.error)) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await Promise.all([request, temporary, response].map(path => rm(path, { force: true }).catch(() => undefined)));
}
`;

export async function startAgentVoice(
  workspace: string,
  turn: string,
  generate = createVoiceClips,
  variantFolder = workspace,
  draft?: AgentNarrationDraft,
) {
  const directory = `.bestgen-voice-${turn}`;
  const folder = join(workspace, directory);
  const helper = `${directory}/narration.mjs`;
  await mkdir(folder);
  const cleanup = () =>
    rm(folder, { recursive: true, force: true }).catch((error: unknown) => {
      log.warn({ errorType: errorKind(error) }, "agent_voice.cleanup_failed");
    });
  try {
    if (!(await writeProjectFile(workspace, helper, script)))
      throw new Error("Не удалось подготовить озвучку для агента.");
  } catch (error) {
    await cleanup();
    throw error;
  }
  const controller = new AbortController();
  const { signal } = controller;
  const seen = new Set<string>();
  const narration = agentNarration(workspace, variantFolder, draft);

  async function serve() {
    while (!signal.aborted) {
      if (!(await lstat(folder)).isDirectory()) throw new Error("Папка озвучки изменена.");
      for (const name of await readdir(folder)) {
        if (signal.aborted) break;
        const id = requestFile.exec(name)?.[1];
        if (!id || seen.has(id)) continue;
        seen.add(id);
        let response;
        try {
          const path = join(folder, name);
          const info = await lstat(path);
          if (!info.isFile() || info.size > requestLimit)
            throw new Error("Некорректный файл запроса озвучки.");
          const input = requestSchema.safeParse(JSON.parse(await readFile(path, "utf8")));
          if (!input.success) throw new Error("Запрос озвучки имеет неверный формат.");
          if ("lines" in input.data && !("operation" in input.data)) {
            const { lines } = input.data;
            if (new Set(lines.map(({ id }) => id)).size !== lines.length)
              throw new Error("У каждой реплики должен быть уникальный id.");
            const generated = await generate(
              workspace,
              lines,
              signal,
              undefined,
              variantFolder,
              draft && workspace,
            );
            for (const result of generated) {
              if ("file" in result)
                await draft?.onStagedClip?.(
                  result.file,
                  lines.find((line) => line.id === result.id)!.text,
                  result.duration,
                );
            }
            response = { lines: generated };
          } else {
            const command =
              "settings" in input.data
                ? { operation: "settings" as const }
                : "variant" in input.data
                  ? { operation: "variant" as const }
                  : input.data;
            response = await narration.execute(command, signal);
          }
        } catch (error) {
          response = {
            error: error instanceof Error ? error.message : "Не удалось создать озвучку.",
          };
        }
        if (signal.aborted) break;
        if (
          !(await writeProjectFile(
            workspace,
            `${directory}/${id}.response.json`,
            JSON.stringify(response),
          ))
        )
          throw new Error("Не удалось сохранить результат озвучки.");
      }
      if (!signal.aborted) await Bun.sleep(200);
    }
  }

  const task = serve().catch(async (error: unknown) => {
    log.warn({ errorType: errorKind(error) }, "agent_voice.bridge_failed");
    await cleanup();
  });
  return {
    helper,
    instructions: narrationInstructions(helper),
    exportRequested: narration.exportRequested,
    cancel() {
      controller.abort();
    },
    async close() {
      controller.abort();
      await task;
      await cleanup();
    },
  };
}
