import { randomUUID } from "node:crypto";
import { copyFile, lstat, mkdir, open, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { renameFile } from "../../../infrastructure/rename-file";
import { narrationDialogueSnapshot } from "../fragments/dialogue-contract";
import type { NarrationFragment, NarrationTakeReference } from "../fragments/plan";
import type { SpeechAudio } from "../providers/adapters/contract";
import { digest, fileDigest } from "../../../infrastructure/digests";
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
const voiceSnapshot = z.object({
  provider: z.enum(["routerai", "polza", "gemini"]),
  model: z.string(),
  voice: z.string(),
  instructions: z.string().optional(),
  instructionField: z.enum(["instructions", "speech_metadata.style"]).optional(),
});
const fragmentSnapshot = z.object({
  text: z.string(),
  synthesisText: z.string(),
  dialogue: narrationDialogueSnapshot.optional(),
  planningText: z.string().optional(),
});
type Snapshot = z.infer<typeof voiceSnapshot>;

export type FragmentStore = { takesDirectory: string; variantId: string };
export type FragmentAudio = {
  path: string;
  extension: "mp3" | "wav";
  duration: number;
  size: number;
};
export type FragmentTakeAudio = FragmentAudio & {
  take: NarrationTakeReference;
  provider?: Snapshot["provider"];
};
export type SavedNarrationTake = Snapshot &
  z.infer<typeof fragmentSnapshot> & {
    reference: NarrationTakeReference;
    takeKey: string;
    createdAt: string;
    audio: FragmentTakeAudio;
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
      const file = await lstat(candidate).catch((error: unknown) => {
        if (!missing(error)) throw error;
      });
      return (
        file?.isFile() &&
        file.size === size &&
        (this.record.state === "ready" || (await fileDigest(candidate)) === sha256)
      );
    };
    if (!(await exact(path))) {
      const partial = path + ".part";
      if (this.record.state === "ready" || !(await exact(partial))) return;
      if (!recover) return this.audio(partial, extension, duration, size);
      await renameFile(partial, path);
      await flushDirectory(this.directory);
    }
    if (recover && this.record.state !== "ready") await this.update("ready");
    return this.audio(path, extension, duration, size);
  }

  private audio(
    path: string,
    extension: FragmentAudio["extension"],
    duration: number,
    size: number,
  ) {
    return {
      path,
      extension,
      duration,
      size,
      take: { fragmentId: this.record.fragmentId, id: this.id },
      provider: voiceSnapshot.safeParse(this.record.voice).data?.provider,
    };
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
      sha256: digest(bytes),
    });
    await this.update("sending", audio);
    const path = join(this.directory, `${this.id}.${extension}`);
    const temporary = path + ".part";
    await durableWrite(temporary, bytes);
    await renameFile(temporary, path);
    await flushDirectory(this.directory);
    await this.update("ready");
    return this.audio(path, extension, duration, audio.size);
  }
}

function fragmentDirectory(store: FragmentStore, fragmentId: string) {
  return join(store.takesDirectory, z.hash("sha256").parse(fragmentId));
}

async function loadAttempt(
  store: FragmentStore,
  directory: string,
  reference: NarrationTakeReference,
) {
  const { fragmentId, id } = reference;
  const path = join(directory, z.uuid().parse(id) + ".json");
  if (!(await lstat(path, { throwIfNoEntry: false }))?.isFile()) return;
  const record = attemptState.parse(JSON.parse(await readFile(path, "utf8")));
  if (
    record.variantId !== store.variantId ||
    record.fragmentId !== fragmentId ||
    id !== record.attemptId
  )
    throw new Error("Идентификаторы журнала фрагмента озвучки не совпадают.");
  return { attempt: new FragmentAttempt(directory, path, record), record };
}

async function fragmentAttempts(store: FragmentStore, fragmentId: string) {
  const directory = fragmentDirectory(store, fragmentId);
  if (!(await lstat(directory, { throwIfNoEntry: false }))?.isDirectory()) return [];
  const files = await readdir(directory);
  const attempts = [];
  for (const file of files) {
    const id = file.slice(0, -5);
    if (!file.endsWith(".json") || !z.uuid().safeParse(id).success) continue;
    const saved = await loadAttempt(store, directory, { fragmentId, id });
    if (saved) attempts.push(saved);
  }
  return attempts.sort((a, b) => b.record.startedAt - a.record.startedAt);
}

async function allFragmentAttempts(store: FragmentStore) {
  const directories = await readdir(store.takesDirectory).catch((error: unknown) => {
    if (missing(error)) return [];
    throw error;
  });
  const attempts = [];
  for (const id of directories) {
    if (/^[a-f0-9]{64}$/.test(id)) attempts.push(...(await fragmentAttempts(store, id)));
  }
  return attempts;
}

export async function savedNarrationTakes(store: FragmentStore): Promise<SavedNarrationTake[]> {
  const takes = [];
  for (const { attempt, record } of await allFragmentAttempts(store)) {
    const audio = await attempt.result(false);
    if (!audio) continue;
    takes.push(savedTake(record, audio));
  }
  return takes.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function savedTake(record: Attempt, audio: FragmentTakeAudio): SavedNarrationTake {
  return {
    ...voiceSnapshot.parse(record.voice),
    ...fragmentSnapshot.parse(record.input),
    reference: audio.take,
    takeKey: record.takeKey,
    createdAt: new Date(record.startedAt).toISOString(),
    audio,
  };
}

export async function copyReadyNarrationTakes(source: FragmentStore, destination: FragmentStore) {
  for (const { attempt, record } of await allFragmentAttempts(source)) {
    const audio = await attempt.result(false);
    if (!audio) continue;
    const directory = fragmentDirectory(destination, record.fragmentId);
    await mkdir(directory, { recursive: true });
    const destinationAudio = join(directory, `${attempt.id}.${audio.extension}`);
    await copyFile(audio.path, destinationAudio);
    if ((await lstat(`${audio.path}.words.json`, { throwIfNoEntry: false }))?.isFile())
      await copyFile(`${audio.path}.words.json`, `${destinationAudio}.words.json`);
    await durableWrite(
      join(directory, attempt.id + ".json"),
      JSON.stringify({
        ...record,
        variantId: destination.variantId,
        state: "ready",
        acknowledged: [],
      }),
    );
  }
}

async function selectedAttempt(store: FragmentStore, selectedTake: NarrationTakeReference) {
  const directory = fragmentDirectory(store, selectedTake.fragmentId);
  return (await lstat(directory, { throwIfNoEntry: false }))?.isDirectory()
    ? await loadAttempt(store, directory, selectedTake)
    : undefined;
}

export async function readNarrationTake(
  store: FragmentStore,
  selectedTake: NarrationTakeReference,
) {
  const saved = await selectedAttempt(store, selectedTake);
  const audio = await saved?.attempt.result(false);
  if (!saved || !audio) throw new Error("Выбранный дубль этого фрагмента недоступен.");
  return savedTake(saved.record, audio);
}

async function readSelectedNarrationTake(
  store: FragmentStore,
  selectedTake: NarrationTakeReference,
  synthesisText: string,
  recover: boolean,
) {
  const saved = await selectedAttempt(store, selectedTake);
  if (!saved || fragmentSnapshot.parse(saved.record.input).synthesisText !== synthesisText)
    throw new Error("Выбранный дубль этого фрагмента недоступен.");
  const source = await saved.attempt.result(recover);
  if (!source) throw new Error("Выбранный дубль этого фрагмента недоступен.");
  return source;
}

export async function inspectFragment(
  store: FragmentStore,
  fragment: NarrationFragment,
  recover: boolean,
): Promise<{ source?: FragmentTakeAudio; unknown: string[] }> {
  if (fragment.selectedTake) {
    const source = await readSelectedNarrationTake(
      store,
      fragment.selectedTake,
      fragment.synthesisText,
      recover,
    );
    return { source, unknown: [] };
  }
  const attempts = await fragmentAttempts(store, fragment.id);
  const acknowledged = new Set(
    attempts.flatMap(({ attempt, record }) =>
      record.state !== "prepared" ? attempt.acknowledged : [],
    ),
  );
  const unknown: string[] = [];
  let source: FragmentTakeAudio | undefined;
  let compatible: FragmentTakeAudio | undefined;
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
  const directory = fragmentDirectory(store, fragment.id);
  const existing = await lstat(directory, { throwIfNoEntry: false });
  if (existing && !existing.isDirectory())
    throw new Error("Служебное хранилище озвучки недоступно.");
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
