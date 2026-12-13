import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, readFile, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { renameFile } from "../../infrastructure/rename-file";
import type { NarrationFragment, NarrationFragmentPlan } from "./narration-fragment-plan";
import type { SpeechAudio } from "./speech-adapters";

const audioInfo = z.object({
  extension: z.enum(["wav", "mp3"]),
  duration: z.number().positive(),
  size: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
const attemptState = z.object({
  attemptId: z.string().regex(/^[0-9a-f-]{36}$/),
  variantId: z.string(),
  fragmentId: z.string(),
  takeKey: z.string(),
  state: z.enum(["prepared", "sending", "ready", "rejected"]),
  startedAt: z.number(),
  acknowledged: z.array(z.string()),
  audio: audioInfo.optional(),
  input: z.unknown(),
  voice: z.unknown(),
});
type Attempt = z.infer<typeof attemptState>;
type Snapshot = Pick<
  NarrationFragmentPlan,
  "provider" | "model" | "voice" | "instructions" | "instructionField"
>;

export type FragmentStore = { takesDirectory: string; variantId: string };
export type FragmentAudio = {
  path: string;
  extension: "mp3" | "wav";
  duration: number;
  size: number;
};

function missing(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

async function flushDirectory(path: string) {
  if (process.platform === "win32") return;
  const directory = await open(path, "r");
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}

async function durableWrite(path: string, value: string | Uint8Array) {
  const file = await open(path, "w", 0o600);
  try {
    await file.writeFile(value);
    await file.sync();
  } finally {
    await file.close();
  }
}

async function attemptHash(path: string) {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest("hex");
}

class FragmentAttempt {
  constructor(
    private readonly directory: string,
    private readonly path: string,
    private record: Attempt,
  ) {}

  get id() {
    return this.record.attemptId;
  }

  get takeKey() {
    return this.record.takeKey;
  }

  get acknowledged() {
    return this.record.acknowledged;
  }

  get unresolved() {
    return this.record.state === "sending" || this.record.state === "ready";
  }

  async result(recover: boolean) {
    if (!this.unresolved || !this.record.audio) return;
    const { extension, duration, size, sha256 } = this.record.audio;
    const path = join(this.directory, `${this.id}.${extension}`);
    const exact = async (candidate: string) => {
      const file = await stat(candidate).catch((error: unknown) => {
        if (!missing(error)) throw error;
      });
      return (
        file?.isFile() &&
        file.size === size &&
        (this.record.state === "ready" || (await attemptHash(candidate)) === sha256)
      );
    };
    if (!(await exact(path))) {
      const partial = path + ".part";
      if (this.record.state === "ready" || !(await exact(partial))) return;
      if (!recover) return { path: partial, extension, duration, size };
      await renameFile(partial, path);
      await flushDirectory(this.directory);
    }
    if (recover && this.record.state !== "ready") await this.update("ready");
    return { path, extension, duration, size };
  }

  async update(state: Attempt["state"], audio = this.record.audio) {
    const next = { ...this.record, state, audio };
    const temporary = this.path + ".tmp";
    await durableWrite(temporary, JSON.stringify(next));
    await renameFile(temporary, this.path);
    await flushDirectory(this.directory);
    this.record = next;
  }

  async save({ bytes, extension, duration }: SpeechAudio) {
    const audio = audioInfo.parse({
      extension,
      duration,
      size: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
    await this.update("sending", audio);
    const path = join(this.directory, `${this.id}.${extension}`);
    const temporary = path + ".part";
    await durableWrite(temporary, bytes);
    await renameFile(temporary, path);
    await flushDirectory(this.directory);
    await this.update("ready");
    return { path, extension, duration, size: audio.size };
  }
}

function fragmentDirectory(store: FragmentStore, fragment: NarrationFragment) {
  return join(store.takesDirectory, fragment.id);
}

export async function inspectFragment(
  store: FragmentStore,
  fragment: NarrationFragment,
  recover: boolean,
): Promise<{ source?: FragmentAudio; unknown: string[] }> {
  const directory = fragmentDirectory(store, fragment);
  const files = await readdir(directory).catch((error: unknown) => {
    if (missing(error)) return [];
    throw error;
  });
  const attempts = [];
  for (const file of files) {
    if (!/^[0-9a-f-]{36}\.json$/.test(file)) continue;
    const path = join(directory, file);
    const record = attemptState.parse(JSON.parse(await readFile(path, "utf8")));
    if (
      record.variantId !== store.variantId ||
      record.fragmentId !== fragment.id ||
      file !== record.attemptId + ".json"
    ) {
      throw new Error("Идентификаторы журнала фрагмента озвучки не совпадают.");
    }
    attempts.push({ attempt: new FragmentAttempt(directory, path, record), record });
  }
  attempts.sort((a, b) => b.record.startedAt - a.record.startedAt);
  const acknowledged = new Set(
    attempts.flatMap(({ attempt, record }) =>
      record.state !== "prepared" ? attempt.acknowledged : [],
    ),
  );
  const unknown: string[] = [];
  let source: FragmentAudio | undefined;
  let compatible: FragmentAudio | undefined;
  for (const { attempt } of attempts) {
    if (!attempt.unresolved) continue;
    const result = await attempt.result(recover);
    if (result) {
      if (attempt.takeKey === fragment.takeKey) source ??= result;
      if (fragment.takeKey === fragment.id) compatible ??= result;
    } else if (!result && !acknowledged.has(attempt.id)) unknown.push(attempt.id);
  }
  return { source: source ?? compatible, unknown };
}

export async function prepareFragmentAttempt(
  store: FragmentStore,
  fragment: NarrationFragment,
  snapshot: Snapshot,
  acknowledged: string[],
) {
  const directory = fragmentDirectory(store, fragment);
  await mkdir(directory, { recursive: true });
  await flushDirectory(store.takesDirectory);
  const attemptId = randomUUID();
  const attempt = new FragmentAttempt(directory, join(directory, `${attemptId}.json`), {
    attemptId,
    variantId: store.variantId,
    fragmentId: fragment.id,
    takeKey: fragment.takeKey,
    state: "prepared",
    startedAt: Date.now(),
    acknowledged,
    input: fragment,
    voice: snapshot,
  });
  try {
    await attempt.update("prepared");
  } catch (error) {
    await rm(join(directory, `${attemptId}.json.tmp`), { force: true }).catch(() => undefined);
    throw error;
  }
  return attempt;
}
