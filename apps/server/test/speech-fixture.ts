import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type NarrationSettingsInput,
  saveNarrationSettings,
} from "../src/features/narration/speech-provider";

export async function withSpeechSettings(
  settings: NarrationSettingsInput,
  run: () => Promise<void>,
) {
  const previous = process.env.BESTGEN_STATE_DIR;
  const directory = await mkdtemp(join(tmpdir(), "bestgen-speech-test-"));
  process.env.BESTGEN_STATE_DIR = directory;
  try {
    saveNarrationSettings(settings);
    await run();
  } finally {
    if (previous === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
}
