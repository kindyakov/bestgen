import { withProjectFileMutation } from "../projects/file-transaction";
import { createHash, randomUUID } from "node:crypto";
import { lstat, readFile, realpath, stat } from "node:fs/promises";
import { basename, isAbsolute, parse } from "node:path";
import { z } from "@hono/zod-openapi";
import { isInstallerFolder } from "../../infrastructure/desktop-paths";
import userFiles from "../../infrastructure/user-files.json";
import { projectPath, writeProjectFile } from "../projects/project-files";
import { readBriefField, saveBriefField } from "../video-brief/brief.service";

export const kind = z.enum(["style", "image", "audio", "settings"]);
export const assetSchema = z.object({
  id: z.uuid(),
  filename: z.string().regex(/^[^/\\:]+$/),
  kind,
  version: z.string().regex(/^[a-f0-9]{64}$/),
});
export const collectionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  assets: z.array(assetSchema),
});
const manifestSchema = z.array(collectionSchema);
type Asset = z.infer<typeof assetSchema>;
const manifestFile = `${userFiles.library}/collections.json`;

export async function libraryFolder(path: string) {
  if (!isAbsolute(path)) throw new Error("Укажите абсолютный путь к библиотеке.");
  const root = await realpath(path);
  if (await isInstallerFolder(root))
    throw new Error("Выберите папку библиотеки вне служебных папок Bestgen.");
  if (parse(root).root === root || !(await stat(root)).isDirectory())
    throw new Error("Выберите папку для библиотеки.");
  return root;
}

export async function readCollections(folder: string) {
  const file = projectPath(folder, manifestFile);
  const previous = await readFile(file, "utf8").catch((error) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  return { collections: previous ? manifestSchema.parse(JSON.parse(previous)) : [], previous };
}

const locks = new Set<string>();

async function changeCollections<T>(
  folder: string,
  change: (collections: z.infer<typeof manifestSchema>) => Promise<T>,
) {
  if (locks.has(folder)) throw new Error("Библиотека уже обновляется. Повторите действие.");
  locks.add(folder);
  try {
    const { collections, previous } = await readCollections(folder);
    const result = await change(collections);
    if (
      !(await writeProjectFile(
        folder,
        manifestFile,
        JSON.stringify(collections, null, 2),
        previous,
      ))
    )
      throw new Error("Библиотека изменилась во время сохранения.");
    return result;
  } finally {
    locks.delete(folder);
  }
}

export function createCollection(folder: string, name: string) {
  return changeCollections(folder, async (collections) => {
    if (collections.some((collection) => collection.name.toLowerCase() === name.toLowerCase()))
      throw new Error("Коллекция с этим именем уже есть.");
    const collection = { id: randomUUID(), name, assets: [] };
    collections.push(collection);
    return collection;
  });
}

function storage(collectionId: string, asset: Asset) {
  return `${userFiles.library}/materials/${collectionId}/${asset.id}/${asset.version}/${asset.filename}`;
}

export async function putMaterial(
  folder: string,
  collectionId: string,
  filename: string,
  materialKind: z.infer<typeof kind>,
  bytes: Uint8Array,
  replaceId?: string,
) {
  if (!bytes.length || bytes.length > 50 * 1024 * 1024)
    throw new Error("Выберите непустой материал размером до 50 МБ.");
  return changeCollections(folder, async (collections) => {
    const collection = collections.find((entry) => entry.id === collectionId);
    if (!collection) throw new Error("Коллекция не найдена.");
    const existing = collection.assets.find((entry) => entry.id === replaceId);
    if (replaceId && !existing) throw new Error("Материал для обновления не найден.");
    const asset = assetSchema.parse({
      id: existing?.id ?? randomUUID(),
      filename: existing?.filename ?? basename(filename),
      kind: existing?.kind ?? materialKind,
      version: createHash("sha256").update(bytes).digest("hex"),
    });
    if (!(await writeProjectFile(folder, storage(collectionId, asset), bytes)))
      throw new Error("Материал уже обновляется.");
    if (existing)
      collection.assets = collection.assets.map((entry) =>
        entry.id === existing.id ? asset : entry,
      );
    else collection.assets.push(asset);
    return asset;
  });
}

export async function readMaterial(
  root: string,
  collectionId: string,
  assetId: string,
  options?: { version: string; maxBytes: number },
) {
  const { collections } = await readCollections(root);
  const asset = collections
    .find((entry) => entry.id === collectionId)
    ?.assets.find((entry) => entry.id === assetId);
  if (!asset) throw new Error("Материал не найден.");
  if (options && asset.version !== options.version)
    throw new Error("Версия материала изменилась. Выберите его заново.");
  const canonicalRoot = await realpath(root);
  const source = projectPath(canonicalRoot, storage(collectionId, asset));
  const file = await lstat(source);
  if (!file.isFile()) throw new Error("Версия материала недоступна.");
  if (options && file.size > options.maxBytes)
    throw new Error("Выберите логотип размером до 2 МБ.");
  const resolved = projectPath(canonicalRoot, await realpath(source));
  const bytes = await readFile(resolved);
  if (createHash("sha256").update(bytes).digest("hex") !== asset.version)
    throw new Error("Файл библиотеки не совпадает с опубликованной версией.");
  return { asset, bytes };
}

export async function copyMaterial(
  root: string,
  project: string,
  collectionId: string,
  assetId: string,
) {
  const { asset, bytes } = await readMaterial(root, collectionId, assetId);
  const path = `assets/library/${collectionId}/${asset.id}/${asset.filename}`;
  if (!(await withProjectFileMutation(project, () => writeProjectFile(project, path, bytes))))
    throw new Error("Копия материала уже обновляется.");
  if (asset.kind === "style") {
    const current = await readBriefField(project, "design");
    if (!(await saveBriefField(project, "design", current.version, bytes.toString("utf8"))))
      throw new Error("Дизайн изменился одновременно с применением стиля.");
  }
  return { asset, path };
}
