import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { writeProjectFile } from "../../projects/project-files";
import { settingsDirectory } from "../providers/settings/studio";

export const pronunciationDictionaryPath = ".bestgen-pronunciation.json";
const dictionaryLimit = 256 * 1024;

export const pronunciationDictionary = z.array(
  z.object({ word: z.string().trim().min(1), pronunciation: z.string().trim().min(1) }),
);

export function parsePronunciationDictionary(contents: string) {
  if (Buffer.byteLength(contents) > dictionaryLimit)
    throw new Error("Словарь произношения слишком велик.");
  return pronunciationDictionary.parse(JSON.parse(contents));
}

export function validatePronunciationDictionary(entries: z.infer<typeof pronunciationDictionary>) {
  if (new Set(entries.map(({ word }) => word.toLowerCase())).size !== entries.length)
    throw new Error("Оставьте одно правило произношения для каждого слова.");
  return entries;
}

export async function readPronunciationDictionary(directory: string) {
  const path = join(directory, pronunciationDictionaryPath);
  const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!info) return [];
  if (!info.isFile() || info.size > dictionaryLimit)
    throw new Error("Не удалось прочитать словарь произношения.");
  return parsePronunciationDictionary(await readFile(path, "utf8"));
}

export async function writePronunciationDictionary(
  directory: string,
  entries: z.infer<typeof pronunciationDictionary>,
) {
  const contents = JSON.stringify(entries);
  if (Buffer.byteLength(contents) > dictionaryLimit)
    throw new Error("Словарь произношения слишком велик.");
  validatePronunciationDictionary(entries);
  if (!(await writeProjectFile(directory, pronunciationDictionaryPath, contents, undefined, true)))
    throw new Error("Словарь произношения уже сохраняется.");
  return entries;
}

export async function narrationPronunciation(folder: string) {
  const [studio, variant] = await Promise.all([
    readPronunciationDictionary(settingsDirectory()),
    readPronunciationDictionary(folder),
  ]);
  return [
    ...new Map([...studio, ...variant].map((entry) => [entry.word.toLowerCase(), entry])).values(),
  ];
}
