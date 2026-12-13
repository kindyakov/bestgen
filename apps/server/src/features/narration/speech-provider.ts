import { createHash, randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "@hono/zod-openapi";
import userFiles from "../../infrastructure/user-files.json";
import { speechAdapters } from "./speech-adapters";
import {
  deleteSpeechCredential,
  readSpeechCredential,
  storeSpeechCredential,
} from "./speech-credentials";

import {
  catalogStatusSchema,
  describeSpeechCatalog,
  speechModelSchema,
  type LiveSpeechCatalog,
} from "./speech-catalog";
import { withSpeechSettingsLock } from "./speech-settings-lock";

export const speechProviderId = z.enum(["routerai", "polza", "gemini"]);
export type SpeechProviderId = z.infer<typeof speechProviderId>;

const fields = z.object({
  model: z.string().trim().max(200),
  voice: z.string().trim().max(200),
  instructions: z.string().trim().max(2_000).optional(),
});
const apiKey = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .regex(/^[!-~]+$/)
  .optional();
export const narrationSelection = fields.extend({ provider: speechProviderId }).strict();
export type NarrationSelection = z.infer<typeof narrationSelection>;
export const narrationSettingsInput = fields.extend({ provider: speechProviderId, apiKey });
export type NarrationSettingsInput = z.infer<typeof narrationSettingsInput>;
export const narrationSettingsUpdate = narrationSettingsInput
  .extend({
    apiKey: z.union([apiKey, z.string().trim().length(0)]),
    removeKey: z.boolean().optional(),
  })
  .refine(({ apiKey, removeKey }) => !apiKey || !removeKey);

export class SpeechCredentialError extends Error {}

const providerSettings = fields.extend({
  hasKey: z.boolean(),
  label: z.string(),
  defaultModel: z.string(),
  catalogStatus: catalogStatusSchema,
  models: z.array(speechModelSchema),
  replacementModel: z.string().optional(),
  replacementVoice: z.string().optional(),
  keySource: z.enum(["local", "environment", "none"]),
});
export const narrationSettingsOutput = z
  .object({
    provider: speechProviderId,
    providers: z.object({
      routerai: providerSettings,
      polza: providerSettings,
      gemini: providerSettings,
    }),
  })
  .openapi("NarrationSettings");
const storedProvider = fields.extend({
  apiKey,
  keyRef: z.uuid().optional(),
  migrationRef: z.uuid().optional(),
});
const storedSettings = z.object({
  provider: speechProviderId,
  providers: z.partialRecord(speechProviderId, storedProvider),
  obsoleteKeyRefs: z.array(z.uuid()).optional(),
});
type StoredSettings = z.infer<typeof storedSettings>;
type StoredProvider = z.infer<typeof storedProvider>;

export function settingsDirectory() {
  return process.env.BESTGEN_STATE_DIR ?? join(process.env.LOCALAPPDATA ?? homedir(), "Bestgen");
}

function environmentProvider(): SpeechProviderId {
  const parsed = speechProviderId.safeParse(process.env.BESTGEN_TTS_PROVIDER);
  return parsed.data ?? "routerai";
}

function readSettings(directory: string): StoredSettings {
  try {
    const raw = readFileSync(join(directory, userFiles.settings), "utf8");
    const parsed = storedSettings.safeParse(JSON.parse(raw));
    if (parsed.success) return parsed.data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return { provider: environmentProvider(), providers: {} };
  }
  throw new Error("Не удалось прочитать настройки озвучки.");
}

function writeSettings(directory: string, settings: StoredSettings) {
  const temporary = join(directory, `narration-settings-${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, JSON.stringify(settings), { flag: "wx", mode: 0o600 });
    renameSync(temporary, join(directory, userFiles.settings));
  } finally {
    rmSync(temporary, { force: true });
  }
}

function withSettings<T>(operation: (directory: string) => Promise<T>) {
  const directory = settingsDirectory();
  return withSpeechSettingsLock(directory, () => operation(directory));
}

async function cleanOldCredentials(directory: string, settings: StoredSettings) {
  if (!settings.obsoleteKeyRefs?.length) return true;
  const results = await Promise.all(settings.obsoleteKeyRefs.map(deleteSpeechCredential));
  if (results.some(Boolean)) {
    const pending = settings.obsoleteKeyRefs.filter((_, index) => !results[index]);
    settings.obsoleteKeyRefs = pending.length ? pending : undefined;
    try {
      writeSettings(directory, settings);
    } catch {
      // The next load can retry clearing any obsolete references that remain on disk.
    }
  }
  return results.every(Boolean);
}

async function loadSettings(directory: string) {
  let settings = readSettings(directory);
  for (const id of speechProviderId.options) {
    const saved = settings.providers[id];
    if (!saved?.apiKey || saved.keyRef) continue;
    const migrationRef = saved.migrationRef ?? randomUUID();
    try {
      if (!saved.migrationRef) {
        const staged = {
          ...settings,
          providers: { ...settings.providers, [id]: { ...saved, migrationRef } },
        };
        writeSettings(directory, staged);
        settings = staged;
      }
    } catch {
      continue;
    }
    const keyRef = await storeSpeechCredential(saved.apiKey, migrationRef);
    if (!keyRef) continue;
    const migrated = {
      ...settings,
      providers: {
        ...settings.providers,
        [id]: { model: saved.model, voice: saved.voice, instructions: saved.instructions, keyRef },
      },
    };
    try {
      writeSettings(directory, migrated);
      settings = migrated;
    } catch {
      // The staged reference lets the next process retry using the same credential.
    }
  }
  await cleanOldCredentials(directory, settings);
  return settings;
}

export function defaultSpeechVoice(model: string) {
  for (const provider of Object.values(speechAdapters)) {
    const known = provider.models.find((entry) => entry.id === model);
    if (known?.defaultVoice) return known.defaultVoice;
  }
  return "";
}

async function resolveProvider(id: SpeechProviderId, saved?: StoredProvider, draftKey?: string) {
  const adapter = speechAdapters[id];
  const model = saved
    ? saved.model || adapter.defaultModel
    : ((id === environmentProvider() ? process.env.BESTGEN_TTS_MODEL : undefined) ??
      adapter.defaultModel);
  const defaultVoice = defaultSpeechVoice(model);
  const voice = saved
    ? saved.voice || defaultVoice
    : ((id === environmentProvider() ? process.env.BESTGEN_TTS_VOICE : undefined) ?? defaultVoice);
  const environmentKey = process.env[adapter.tokenName];
  const local = Boolean(draftKey || saved?.apiKey || saved?.keyRef);
  const protectedKey = saved?.keyRef ? await readSpeechCredential(saved.keyRef) : undefined;
  const localKey = draftKey ?? saved?.apiKey ?? protectedKey ?? undefined;
  const token = localKey ?? (!local || id === "gemini" ? environmentKey : undefined);
  const keySource = localKey ? "local" : token ? "environment" : local ? "local" : "none";
  return {
    id,
    adapter,
    model,
    voice,
    token,
    keySource,
    instructions: saved?.instructions,
  } as const;
}

export function speechProvider(id?: SpeechProviderId, selection?: NarrationSelection) {
  return withSettings(async (directory) => {
    const settings = await loadSettings(directory);
    const selected = id ?? settings.provider;
    const saved = settings.providers[selected];
    return resolveProvider(
      selected,
      selection && selected === selection.provider
        ? { ...saved, ...selection, instructions: selection.instructions }
        : saved,
    );
  });
}

export function speechModelFor(settings: Awaited<ReturnType<typeof speechProvider>>) {
  const { adapter, id, model, token } = settings;
  const catalog = refreshedCatalogs.get(catalogKey(settingsDirectory(), id));
  const liveModel = catalog?.tokenHash === tokenHash(token) ? catalog?.live?.get(model) : undefined;
  return liveModel ?? adapter.models.find((entry) => entry.id === model);
}

export function speechProviderForSettings({
  provider,
  apiKey: draftKey,
  ...fields
}: NarrationSettingsInput) {
  return withSettings(async (directory) => {
    const settings = await loadSettings(directory);
    const saved = settings.providers[provider];
    return resolveProvider(
      provider,
      { ...saved, ...fields, instructions: fields.instructions ?? saved?.instructions },
      draftKey,
    );
  });
}

async function publicSettings(
  directory: string,
  settings: StoredSettings,
): Promise<z.infer<typeof narrationSettingsOutput>> {
  async function forProvider(id: SpeechProviderId) {
    const { adapter, model, voice, token, keySource, instructions } = await resolveProvider(
      id,
      settings.providers[id],
    );
    const cache = refreshedCatalogs.get(catalogKey(directory, id));
    const refresh = cache?.tokenHash === tokenHash(token) ? cache : undefined;
    return {
      label: adapter.name,
      defaultModel: adapter.defaultModel,
      model,
      voice,
      instructions,
      hasKey: Boolean(token),
      keySource,
      ...describeSpeechCatalog(adapter.models, model, voice, refresh),
    };
  }
  const [routerai, polza, gemini] = await Promise.all([
    forProvider("routerai"),
    forProvider("polza"),
    forProvider("gemini"),
  ]);
  return { provider: settings.provider, providers: { routerai, polza, gemini } };
}

export function narrationSettings() {
  return withSettings(async (directory) =>
    publicSettings(directory, await loadSettings(directory)),
  );
}

export function saveNarrationSettings({
  provider,
  apiKey: replacement,
  removeKey,
  model,
  voice,
  instructions,
}: z.infer<typeof narrationSettingsUpdate>) {
  return withSettings(async (directory) => {
    const settings = readSettings(directory);
    const previous = settings.providers[provider];
    const oldRef = previous?.keyRef;
    let newRef: string | undefined;
    if (replacement) {
      const stagedRef = randomUUID();
      settings.obsoleteKeyRefs = [...(settings.obsoleteKeyRefs ?? []), stagedRef];
      // A restart can remove the staged credential unless the next settings
      // update atomically promotes it to the active reference.
      writeSettings(directory, settings);
      newRef = await storeSpeechCredential(replacement, stagedRef);
      if (newRef) {
        settings.obsoleteKeyRefs = settings.obsoleteKeyRefs.filter((ref) => ref !== newRef);
      }
    }
    if (replacement && oldRef && !newRef)
      throw new SpeechCredentialError("Защищённое хранилище озвучки недоступно.");
    const keyRef = replacement || removeKey ? newRef : oldRef;
    const apiKey = removeKey || keyRef ? undefined : replacement || previous?.apiKey;
    settings.provider = provider;
    const migrationRef = replacement || removeKey ? undefined : previous?.migrationRef;
    settings.providers[provider] = {
      model,
      voice,
      instructions: instructions ?? previous?.instructions,
      keyRef,
      apiKey,
      migrationRef,
    };
    const obsolete = [oldRef, previous?.migrationRef].filter(
      (ref): ref is string => !!ref && ref !== keyRef && ref !== migrationRef,
    );
    if (obsolete.length)
      settings.obsoleteKeyRefs = [...(settings.obsoleteKeyRefs ?? []), ...obsolete];
    writeSettings(directory, settings);
    const cleaned = await cleanOldCredentials(directory, settings);
    if (!cleaned && (removeKey || replacement)) {
      throw new SpeechCredentialError(
        removeKey
          ? "Локальный ключ отключён. Не удалось завершить удаление из защищённого хранилища. Повторите удаление."
          : "Новый ключ сохранён. Не удалось завершить очистку защищённого хранилища.",
      );
    }
    return publicSettings(directory, settings);
  });
}

type RefreshedCatalog = { tokenHash?: string; live?: LiveSpeechCatalog };
const refreshedCatalogs = new Map<string, RefreshedCatalog>();

function tokenHash(token?: string) {
  return token ? createHash("sha256").update(token).digest("hex") : undefined;
}

function catalogKey(directory: string, id: SpeechProviderId) {
  return join(directory, id);
}

export async function refreshNarrationCatalog(
  id: SpeechProviderId,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
) {
  const directory = settingsDirectory();
  const provider = await withSettings(async (directory) => {
    const settings = await loadSettings(directory);
    return resolveProvider(id, settings.providers[id]);
  });
  const key = catalogKey(directory, id);
  const refreshed: RefreshedCatalog = { tokenHash: tokenHash(provider.token) };
  refreshedCatalogs.set(key, refreshed);
  if (provider.token)
    refreshed.live = await provider.adapter.catalog({ token: provider.token, signal, fetcher });
  return narrationSettings();
}
