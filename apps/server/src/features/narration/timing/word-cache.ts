import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, rm, writeFile } from "node:fs/promises";
import { z } from "zod";
import { renameFile } from "../../../infrastructure/rename-file";
import { digest, narrationRecordingLimit } from "../persistence/pending";
import type { TimedWord } from "../providers/adapters";
const storedWords = z.object({
  audio: z.hash("sha256"),
  words: z
    .array(
      z.object({
        word: z.string().min(1),
        start: z.number().nonnegative(),
        end: z.number().nonnegative(),
      }),
    )
    .min(1),
});

export async function readSpeechWords(path: string) {
  const cache = `${path}.words.json`;
  if (!(await lstat(cache, { throwIfNoEntry: false }))?.isFile()) return;
  try {
    const saved = storedWords.parse(JSON.parse(await readFile(cache, "utf8")));
    if (saved.audio === (await audioDigest(path))) return saved.words;
  } catch {
    // Missing or damaged cached recognition requires the author's approval to replace.
  }
}

async function audioDigest(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function saveWords(path: string, audio: string, words: TimedWord[]) {
  const data = storedWords.parse({ audio, words });
  const cache = `${path}.words.json`;
  const temporary = `${cache}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(data), { flag: "wx", flush: true });
    await renameFile(temporary, cache);
  } finally {
    await rm(temporary, { force: true });
  }
  return data.words;
}

export async function storeSpeechWords(path: string, words: TimedWord[]) {
  return saveWords(path, await audioDigest(path), words);
}

export async function recognizeSpeechWords(
  path: string,
  recognize: (bytes: Uint8Array<ArrayBuffer>) => Promise<TimedWord[]>,
) {
  const stored = await readSpeechWords(path);
  if (stored) return stored;
  const info = await lstat(path, { throwIfNoEntry: false });
  if (!info?.isFile() || !info.size) throw new Error("Сохранённая аудиозапись недоступна.");
  if (info.size > narrationRecordingLimit)
    throw new Error("Запись слишком велика для получения меток слов.");
  const bytes = await readFile(path);
  const words = await recognize(bytes);
  return saveWords(path, digest(bytes), words);
}
