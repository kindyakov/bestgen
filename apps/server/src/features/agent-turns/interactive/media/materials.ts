import type { InteractiveAsset } from "@bestgen/interactive-chat/message";
import { lstat, readdir } from "node:fs/promises";
import { extname, join, posix } from "node:path";
import { libraryFolder, readCollections, readMaterial } from "../../../library/library.service";
import { fileContents, readProjectBytes } from "../../../projects/file-transaction";
import { imageTypes, safeMediaPath } from "./media-snapshots";

const maxBytes = 10 * 1024 * 1024;
const extension = (filename: string) => extname(filename).toLowerCase().slice(1);
const publishedImage = (filename: string) => Object.hasOwn(imageTypes, extension(filename));

export async function listInteractiveMaterials(folder: string, library?: string) {
  const assets: InteractiveAsset[] = [];
  async function visit(directory: string, depth: number) {
    const info = await lstat(join(folder, directory)).catch(() => undefined);
    if (!info?.isDirectory()) return;
    const files = await readdir(join(folder, directory), { withFileTypes: true }).catch(() => []);
    for (const entry of files) {
      if (assets.length >= 100) break;
      const path = `${directory}/${entry.name}`;
      if (!safeMediaPath(path)) continue;
      if (entry.isDirectory() && depth > 0) await visit(path, depth - 1);
      if (entry.isFile() && publishedImage(path))
        assets.push({ value: `p:${path}`, label: path, source: "variant" });
    }
  }
  await visit("assets", 3);
  if (!library) return { assets };
  try {
    const { collections } = await readCollections(await libraryFolder(library));
    const libraryAssets: InteractiveAsset[] = [];
    for (const collection of collections) {
      for (const asset of collection.assets) {
        if (libraryAssets.length === 100) break;
        if (asset.kind === "image" && publishedImage(asset.filename))
          libraryAssets.push({
            value: `l:${collection.id}:${asset.id}:${asset.version}`,
            label: `${collection.name} · ${asset.filename}`,
            source: "library",
          });
      }
    }
    return { assets: [...assets, ...libraryAssets] };
  } catch {
    return { assets, libraryUnavailable: true };
  }
}

export async function resolveInteractiveMaterial(folder: string, value: string, library?: string) {
  if (value.startsWith("p:")) {
    const path = value.slice(2);
    if (!path.startsWith("assets/") || !safeMediaPath(path) || !publishedImage(path))
      throw new Error("Выберите разрешённое изображение варианта.");
    const bytes = await readProjectBytes(folder, path, maxBytes + 1);
    if (!bytes?.length || bytes.length > maxBytes)
      throw new Error("Изображение варианта недоступно.");
    return { label: path, path, bytes, mime: imageTypes[extension(path)]!, copy: false };
  }
  const ids = /^l:([a-f0-9-]{36}):([a-f0-9-]{36}):([a-f0-9]{64})$/.exec(value);
  if (!ids || !library) throw new Error("Выберите разрешённое изображение библиотеки.");
  const collectionId = ids[1]!;
  const assetId = ids[2]!;
  const version = ids[3]!;
  const root = await libraryFolder(library);
  if (root === folder) throw new Error("Для библиотеки выберите отдельную папку.");
  const { asset, bytes } = await readMaterial(root, collectionId, assetId, { version, maxBytes });
  if (
    asset.kind !== "image" ||
    !publishedImage(asset.filename) ||
    posix.basename(asset.filename) !== asset.filename
  )
    throw new Error("Этот материал библиотеки недоступен для карточки.");
  const { collections } = await readCollections(root);
  const collection = collections.find(({ id }) => id === collectionId);
  if (!collection) throw new Error("Коллекция недоступна.");
  return {
    label: `${collection.name} · ${asset.filename}`,
    path: `assets/library/${collectionId}/${asset.id}/${asset.version}.${extension(asset.filename)}`,
    mime: imageTypes[extension(asset.filename)]!,
    bytes,
    copy: true,
  };
}

export function interactiveReplyMaterial(folder: string, request: InteractiveRequest) {
  return "asset" in request.values && request.values.asset
    ? resolveInteractiveMaterial(folder, request.values.asset, request.libraryFolder)
    : undefined;
}

export async function libraryMaterialCopy(
  folder: string,
  material: Awaited<ReturnType<typeof resolveInteractiveMaterial>>,
) {
  if (!material.copy) return;
  return {
    path: material.path,
    before: await fileContents(folder, material.path),
    after: material.bytes.toString("base64"),
  };
}
import type { InteractiveRequest } from "@bestgen/interactive-chat/message";
