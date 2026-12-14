import { createHash } from "node:crypto";
import {
  applyProjectFiles,
  fileContents,
  type ProjectFileChange,
} from "../projects/file-transaction";
import { briefFiles } from "./brief.service";

const receiptRoot = ".bestgen-style-receipts";
export const isStyleReceiptPath = (path: string) =>
  /^\.bestgen-style-receipts\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.json$/.test(path);

export async function applyStyleDocument(
  folder: string,
  messageId: string,
  document: string,
  receiptValue: string,
  material?: ProjectFileChange,
) {
  const receiptPath = `${receiptRoot}/${messageId}.json`;
  const design = Buffer.from(document).toString("base64");
  const digest = createHash("sha256")
    .update(JSON.stringify([receiptValue, document]))
    .digest("hex");
  const receipt = Buffer.from(JSON.stringify({ digest })).toString("base64");
  const previous = await fileContents(folder, receiptPath);
  if (previous === receipt) return;
  const currentDesign = await fileContents(folder, briefFiles.design);
  if (previous === Buffer.from(receiptValue).toString("base64") && currentDesign === design) return;
  if (previous !== null) throw new Error("Для этой карточки уже применён стиль.");
  const changes: ProjectFileChange[] = [
    {
      path: briefFiles.design,
      before: currentDesign,
      after: design,
    },
    { path: receiptPath, before: null, after: receipt },
  ];
  if (material) changes.unshift(material);
  if ((await applyProjectFiles(folder, changes, { durable: true })).length)
    throw new Error("Файлы изменились во время применения стиля. Повторите действие.");
}
