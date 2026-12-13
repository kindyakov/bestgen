import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readProjectBytes, type ProjectFileChange } from "../../projects/file-transaction";
import { briefFiles } from "../../video-brief/brief.service";
import { fragmentOptions } from "../persistence/jobs";
import { pronunciationDictionaryPath } from "../persistence/pronunciation";
import { readSelectedNarrationTake } from "../persistence/takes";
import { readNarrationVariantId } from "../persistence/variant";
import { variantNarrationSettingsPath } from "../providers/settings/variant";
import { narrationSelectionsPath, parseNarrationSelections } from "./catalogue";
import { fragmentInputs } from "./selection";

function choices(contents: string | null) {
  return contents === null
    ? {}
    : parseNarrationSelections(Buffer.from(contents, "base64").toString("utf8"));
}

export async function validateNarrationTakeEdit(folder: string, entries: ProjectFileChange[]) {
  const change = entries.find(({ path }) => path === narrationSelectionsPath);
  if (!change || change.after === null) return;
  const before = choices(change.before);
  const selected = Object.entries(choices(change.after)).filter(
    ([id, take]) => before[id]?.id !== take.id || before[id]?.fragmentId !== take.fragmentId,
  );
  if (!selected.length) return;
  const variantId = readNarrationVariantId(folder);
  if (!variantId) throw new Error("Выбранный дубль этого фрагмента недоступен.");

  const snapshot = await mkdtemp(join(tmpdir(), "bestgen-narration-selection-"));
  try {
    await Promise.all(
      [
        "index.html",
        briefFiles.narration,
        variantNarrationSettingsPath,
        pronunciationDictionaryPath,
      ].map(async (path) => {
        const proposed = entries.find((entry) => entry.path === path);
        const bytes = proposed
          ? proposed.after === null
            ? null
            : Buffer.from(proposed.after, "base64")
          : await readProjectBytes(folder, path);
        if (bytes !== null) await writeFile(join(snapshot, path), bytes);
      }),
    );
    const { plan } = await fragmentInputs(snapshot, true, folder);
    const texts = new Map(plan.fragments.map(({ id, synthesisText }) => [id, synthesisText]));
    const store = fragmentOptions(folder, { id: variantId, variantId, plan });
    for (const [id, take] of selected)
      await readSelectedNarrationTake(store, take, texts.get(id), false, true);
  } finally {
    await rm(snapshot, { recursive: true, force: true });
  }
}
