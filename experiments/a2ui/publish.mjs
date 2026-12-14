import { randomUUID } from "node:crypto";
import { rename, rm } from "node:fs/promises";

const input = Bun.argv[2];
if (!input) throw new Error("Usage: bun .bestgen-a2ui/publish.mjs FILE|--help");
if (input === "--help") {
  process.stdout.write(await Bun.file(new URL("HELP.md", import.meta.url)).text());
} else {
  const requestId = randomUUID();
  const request = new URL(requestId + ".request", import.meta.url);
  const temporary = new URL(requestId + ".tmp", import.meta.url);
  const receipt = new URL(requestId + ".receipt", import.meta.url);
  try {
    const source = Bun.file(input);
    if (source.size > 65536) throw new Error("Input exceeds 64 KiB");
    await Bun.write(temporary, source);
    await rename(temporary, request);
    const deadline = Date.now() + 15_000;
    while (!(await Bun.file(receipt).exists())) {
      if (Date.now() >= deadline) throw new Error("Studio did not acknowledge publication");
      await Bun.sleep(125);
    }
    const result = await Bun.file(receipt).json();
    if (result.error) {
      console.error(result.error);
      process.exitCode = 1;
    } else {
      console.log("Published A2UI messages:", result.messages);
    }
  } finally {
    await Promise.all([temporary, request, receipt].map((file) => rm(file, { force: true })));
  }
}
