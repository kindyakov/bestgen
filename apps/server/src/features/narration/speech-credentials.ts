import { randomUUID } from "node:crypto";

const service = "Bestgen Narration";

export async function readSpeechCredential(name: string) {
  try {
    return await Bun.secrets.get({ service, name });
  } catch {
    return null;
  }
}

export async function deleteSpeechCredential(name: string) {
  try {
    await Bun.secrets.delete({ service, name });
    return true;
  } catch {
    return false;
  }
}

export async function storeSpeechCredential(value: string, name: string = randomUUID()) {
  try {
    await Bun.secrets.set({ service, name, value, persist: "local" });
    if ((await readSpeechCredential(name)) === value) return name;
  } catch {
    // The native credential service can be unavailable in a local session.
  }
  await deleteSpeechCredential(name);
  return undefined;
}
