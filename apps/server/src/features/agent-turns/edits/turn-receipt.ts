import { z } from "zod";
import { narrationTurnPaths } from "../../narration/persistence/editable-state";
import {
  fileContents,
  isEditableProjectPath,
  isRecoverableProjectPath,
  readProjectBytes,
  waitForProjectFiles,
} from "../../projects/file-transaction";

export const turnIdentity = z.object({ engine: z.enum(["codex", "claude"]), id: z.uuid() });
export type TurnIdentity = z.infer<typeof turnIdentity>;

function fileChanges(allowed: (path: string) => boolean) {
  return z.array(
    z.object({
      path: z.string().refine((path) => allowed(path) || narrationTurnPaths.includes(path)),
      before: z.string().nullable(),
      after: z.string().nullable(),
    }),
  );
}
export const turnFiles = fileChanges(isEditableProjectPath);
export const recoverableTurnFiles = fileChanges(isRecoverableProjectPath);
type Receipt = { turn: string; files: z.infer<typeof turnFiles> };
const headerLength = 39; // JSON string containing a UUID, and newline

function receiptPath(engine: TurnIdentity["engine"]) {
  return `.bestgen-agent-undo-${engine}.jsonl`;
}

export function isTurnReceiptPath(path: string) {
  return turnIdentity.shape.engine.options.some((engine) => path === receiptPath(engine));
}

async function loadTurnReceipt(folder: string, engine: TurnIdentity["engine"]) {
  const saved = await readProjectBytes(folder, receiptPath(engine));
  if (!saved) return undefined;
  const [header, files] = saved.toString("utf8").split("\n", 2);
  const turn = turnIdentity.shape.id.nullable().parse(JSON.parse(header!));
  return turn ? { turn, files: recoverableTurnFiles.parse(JSON.parse(files!)) } : null;
}

export async function readTurnReceipt(folder: string, engine: TurnIdentity["engine"]) {
  await waitForProjectFiles(folder);
  return loadTurnReceipt(folder, engine);
}

export async function readUndoCompositions(folder: string, withinProjectMutation: boolean) {
  if (!withinProjectMutation) await waitForProjectFiles(folder);
  const receipts = await Promise.all(
    turnIdentity.shape.engine.options.map((engine) => loadTurnReceipt(folder, engine)),
  );
  return receipts.flatMap((receipt) => {
    const before = receipt?.files.find(({ path }) => path === "index.html")?.before;
    return before ? [Buffer.from(before, "base64").toString("utf8")] : [];
  });
}

export async function readTurnId(folder: string, engine: TurnIdentity["engine"]) {
  await waitForProjectFiles(folder);
  const saved = await readProjectBytes(folder, receiptPath(engine), headerLength);
  if (!saved) return undefined;
  const [header] = saved.toString("utf8").split("\n", 1);
  return turnIdentity.shape.id.nullable().parse(JSON.parse(header!));
}

export async function turnReceiptChange(
  folder: string,
  engine: TurnIdentity["engine"],
  receipt: Receipt | null,
) {
  const path = receiptPath(engine);
  const before = await fileContents(folder, path);
  const receiptText = receipt
    ? JSON.stringify(receipt.turn) + "\n" + JSON.stringify(receipt.files)
    : "null\n";
  return { path, before, after: Buffer.from(receiptText).toString("base64") };
}
