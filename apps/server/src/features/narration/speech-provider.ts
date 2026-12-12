import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import userFiles from "../../infrastructure/user-files.json";

const providers = {
  routerai: {
    name: "RouterAI",
    baseUrl: "https://routerai.ru/api/v1",
    tokenName: "ROUTERAI_API_KEY",
    defaultModel: "x-ai/grok-voice-tts-1.0",
  },
  polza: {
    name: "PolzaAI",
    baseUrl: "https://polza.ai/api/v1",
    tokenName: "POLZA_API_KEY",
    defaultModel: "openai/gpt-4o-mini-tts",
  },
} as const;
const providerId = z.enum(["routerai", "polza"]);
type ProviderId = z.infer<typeof providerId>;
const fields = z.object({
  model: z.string().trim().max(200),
  voice: z.string().trim().max(200),
  apiKey: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .regex(/^[!-~]+$/)
    .optional(),
});
export const narrationSettingsInput = fields.extend({ provider: providerId });
export type NarrationSettingsInput = z.infer<typeof narrationSettingsInput>;
const providerSettings = fields.omit({ apiKey: true }).extend({ hasKey: z.boolean() });
export const narrationSettingsOutput = z.object({
  provider: providerId,
  providers: z.object({ routerai: providerSettings, polza: providerSettings }),
});
const storedSettings = z.object({
  provider: providerId,
  providers: z.partialRecord(providerId, fields),
});

function settingsDirectory() {
  return process.env.BESTGEN_STATE_DIR ?? join(process.env.LOCALAPPDATA ?? homedir(), "Bestgen");
}

function environmentProvider(): ProviderId {
  return process.env.BESTGEN_TTS_PROVIDER === "polza" ? "polza" : "routerai";
}

function readSettings(): z.infer<typeof storedSettings> {
  try {
    const raw = readFileSync(join(settingsDirectory(), userFiles.settings), "utf8");
    const parsed = storedSettings.safeParse(JSON.parse(raw));
    if (parsed.success) return parsed.data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return { provider: environmentProvider(), providers: {} };
  }
  throw new Error("Не удалось прочитать настройки озвучки.");
}

export function defaultSpeechVoice(model: string) {
  if (model === providers.routerai.defaultModel) return "eve";
  if (model === providers.polza.defaultModel) return "alloy";
  return "";
}

function resolveProvider(id: ProviderId, saved?: z.infer<typeof fields>) {
  const provider = providers[id];
  const model = saved
    ? saved.model || provider.defaultModel
    : ((id === environmentProvider() ? process.env.BESTGEN_TTS_MODEL : undefined) ??
      provider.defaultModel);
  const defaultVoice = defaultSpeechVoice(model);
  const voice = saved
    ? saved.voice || defaultVoice
    : ((id === environmentProvider() ? process.env.BESTGEN_TTS_VOICE : undefined) ?? defaultVoice);
  const token = saved?.apiKey ?? process.env[provider.tokenName];
  return { ...provider, model, voice, token };
}

export function speechProvider() {
  const settings = readSettings();
  return resolveProvider(settings.provider, settings.providers[settings.provider]);
}

export function speechProviderForSettings({ provider, ...fields }: NarrationSettingsInput) {
  return resolveProvider(provider, {
    ...fields,
    apiKey: fields.apiKey ?? readSettings().providers[provider]?.apiKey,
  });
}

export function narrationSettings(): z.infer<typeof narrationSettingsOutput> {
  const settings = readSettings();
  function publicSettings(id: ProviderId) {
    const { model, voice, token } = resolveProvider(id, settings.providers[id]);
    return { model, voice, hasKey: Boolean(token) };
  }
  return {
    provider: settings.provider,
    providers: { routerai: publicSettings("routerai"), polza: publicSettings("polza") },
  };
}

export function saveNarrationSettings({
  provider,
  ...fields
}: z.infer<typeof narrationSettingsInput>) {
  const settings = readSettings();
  const directory = settingsDirectory();
  const temporary = join(directory, `narration-settings-${randomUUID()}.tmp`);
  settings.provider = provider;
  settings.providers[provider] = {
    ...fields,
    apiKey: fields.apiKey ?? settings.providers[provider]?.apiKey,
  };
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(temporary, JSON.stringify(settings), { flag: "wx", mode: 0o600 });
    renameSync(temporary, join(directory, userFiles.settings));
  } finally {
    rmSync(temporary, { force: true });
  }
  return narrationSettings();
}
