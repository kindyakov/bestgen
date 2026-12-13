import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type NarrationSettingsInput,
  saveNarrationSettings,
} from "../src/features/narration/providers/settings/studio";
export function fixtureMp3(frames = 8) {
  const bytes = new Uint8Array(417 * frames);
  for (let frame = 0; frame < frames; frame++) {
    bytes.set([0xff, 0xfb, 0x90, 0x00], frame * 417);
  }
  return bytes;
}

export async function withSpeechSettings(
  settings: NarrationSettingsInput,
  run: () => Promise<void>,
) {
  const previous = process.env.BESTGEN_STATE_DIR;
  const directory = await mkdtemp(join(tmpdir(), "bestgen-speech-test-"));
  process.env.BESTGEN_STATE_DIR = directory;
  try {
    await saveNarrationSettings(settings);
    await run();
  } finally {
    if (previous === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
}
