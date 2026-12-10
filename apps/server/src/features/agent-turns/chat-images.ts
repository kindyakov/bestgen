import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ChatAttachment } from "@bestgen/workerdeck/chat";

const imageExtensions = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);

export const chatImageId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:png|jpg|webp|gif)$/;

export async function saveChatAttachments(directory: string, files: readonly File[]) {
  const attachments: ChatAttachment[] = [];
  const saved: string[] = [];
  try {
    for (const file of files) {
      const extension = imageExtensions.get(file.type);
      if (!extension) {
        attachments.push({ name: file.name });
        continue;
      }
      const imageId = `${randomUUID()}.${extension}`;
      const imageDirectory = join(directory, "images");
      if (saved.length === 0) await mkdir(imageDirectory, { recursive: true });
      const path = join(imageDirectory, imageId);
      await writeFile(path, new Uint8Array(await file.arrayBuffer()), { flag: "wx" });
      saved.push(path);
      attachments.push({ name: file.name, imageId });
    }
    return attachments;
  } catch (error) {
    await Promise.allSettled(saved.map((path) => unlink(path)));
    throw error;
  }
}

export async function readChatImage(directory: string, imageId: string) {
  if (!chatImageId.test(imageId)) return undefined;
  const file = Bun.file(join(directory, "images", imageId));
  return (await file.exists()) ? file : undefined;
}
