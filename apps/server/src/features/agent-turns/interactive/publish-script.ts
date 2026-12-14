export const publishScript = `
import { randomUUID } from "node:crypto";
import { rename, rm } from "node:fs/promises";

const input = Bun.argv[2];
if (!input || input === "--help") {
  process.stdout.write(await Bun.file(new URL("SKILL.md", import.meta.url)).text());
} else {
  const id = randomUUID();
  const listing = input === "--voice-samples";
  const request = new URL(id + (listing ? ".samples" : ".request"), import.meta.url);
  const temporary = new URL(id + ".tmp", import.meta.url);
  const receipt = new URL(id + ".receipt", import.meta.url);
  try {
    const source = listing ? "" : Bun.file(input);
    if (!listing && source.size > 65536) throw new Error("Описание A2UI больше 64 КиБ.");
    await Bun.write(temporary, source);
    await rename(temporary, request);
    const deadline = Date.now() + 15000;
    while (!(await Bun.file(receipt).exists())) {
      if (Date.now() >= deadline) throw new Error("Bestgen не подтвердил публикацию.");
      await Bun.sleep(125);
    }
    const result = await Bun.file(receipt).json();
    if (result.error) {
      console.error(result.error);
      process.exitCode = 1;
    } else if (listing) {
      console.log(JSON.stringify(result.samples, null, 2));
    } else {
      console.log("Карточка опубликована:", result.surfaceId);
    }
  } finally {
    await Promise.all([temporary, request, receipt].map((file) => rm(file, { force: true })));
  }
}
`;
