import { expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../src/api";
import userFiles from "../src/infrastructure/user-files.json";
import { fixtureMp3 } from "./speech-fixture";

const path = "/narration/settings";

function request(body: object, url = path, method = "PUT") {
  return api.request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("legacy narration settings survive a failed protected migration and permit key replacement and removal", async () => {
  const directory = await mkdtemp(join(tmpdir(), "bestgen-settings-migration-"));
  const file = Bun.file(join(directory, userFiles.settings));
  const previousDirectory = process.env.BESTGEN_STATE_DIR;
  const previousEnvironmentKey = process.env.ROUTERAI_API_KEY;
  const oldKey = "fixture-local-key";
  const newKey = "fixture-replacement-key";
  const draft = { provider: "routerai", model: "fixture/old-model", voice: "old-voice" };
  const secrets = new Map<string, string>();
  let readable = false;
  const get = spyOn(Bun.secrets, "get").mockImplementation(async ({ name }) => {
    return readable ? (secrets.get(name) ?? null) : null;
  });
  const set = spyOn(Bun.secrets, "set").mockImplementation(async ({ name, value }) => {
    secrets.set(name, value);
  });
  const remove = spyOn(Bun.secrets, "delete").mockImplementation(async ({ name }) => {
    return secrets.delete(name);
  });
  process.env.BESTGEN_STATE_DIR = directory;
  process.env.ROUTERAI_API_KEY = "fixture-environment-key";

  try {
    await file.write(
      JSON.stringify({
        provider: draft.provider,
        providers: { routerai: { model: draft.model, voice: draft.voice, apiKey: oldKey } },
      }),
    );
    const failedMigration = await api.request(path);
    expect(failedMigration.status).toBe(200);
    expect(await failedMigration.json()).toMatchObject({
      provider: draft.provider,
      providers: { routerai: { model: draft.model, voice: draft.voice, keySource: "local" } },
    });
    expect(await file.text()).toContain(oldKey);

    readable = true;
    const migrated = await api.request(path);
    expect(await migrated.text()).not.toContain(oldKey);
    expect(await file.text()).not.toContain(oldKey);

    expect((await request({ ...draft, apiKey: newKey, removeKey: true })).status).toBe(400);
    const replaced = await request({ ...draft, apiKey: newKey });
    expect(replaced.status).toBe(200);
    expect(await replaced.text()).not.toContain(newKey);
    expect(await file.text()).not.toContain(newKey);

    const removed = await request({ ...draft, removeKey: true });
    expect(await removed.json()).toMatchObject({
      provider: draft.provider,
      providers: { routerai: { model: draft.model, voice: draft.voice, keySource: "environment" } },
    });
    delete process.env.ROUTERAI_API_KEY;
    expect(await (await api.request(path)).json()).toMatchObject({
      providers: { routerai: { hasKey: false, keySource: "none" } },
    });
  } finally {
    get.mockRestore();
    set.mockRestore();
    remove.mockRestore();
    if (previousDirectory === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = previousDirectory;
    if (previousEnvironmentKey === undefined) delete process.env.ROUTERAI_API_KEY;
    else process.env.ROUTERAI_API_KEY = previousEnvironmentKey;
    await rm(directory, { recursive: true, force: true });
  }
});

test.each([
  ["routerai", "ROUTERAI_API_KEY", "https://routerai.ru/api/v1/models"],
  ["polza", "POLZA_API_KEY", "https://polza.ai/api/v1/models?type=tts"],
] as const)(
  "the %s catalog refresh preserves a manual choice and falls back when metadata is missing",
  async (provider, envName, url) => {
    const directory = await mkdtemp(join(tmpdir(), "bestgen-settings-catalog-"));
    const previousDirectory = process.env.BESTGEN_STATE_DIR;
    const previousKey = process.env[envName];
    process.env.BESTGEN_STATE_DIR = directory;
    process.env[envName] = "fixture-env-only-key";
    const draft = { provider, model: "fixture/old-model", voice: "previous-voice" };
    let calls = 0;
    let metadata = true;
    const transport = spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(
        async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
          const req = new Request(input, init);
          expect(req.url).toBe(url);
          expect(req.headers.get("authorization")).toBe("Bearer fixture-env-only-key");
          calls++;
          return Response.json({
            data: metadata
              ? [
                  {
                    id: "fixture/new-model",
                    name: "Новая модель",
                    type: "tts",
                    endpoints: ["/api/v1/audio/speech"],
                    voices: [{ id: "new-voice", name: "Новый голос" }],
                  },
                  { id: "fixture/stt", name: "Распознавание", type: "stt" },
                  { id: "fixture-ignored-key", name: "fixture-env-only-key", type: "tts" },
                ]
              : [{ id: "fixture/no-metadata", name: "Без метаданных" }],
          });
        },
        { preconnect: fetch.preconnect },
      ),
    );
    const refresh = () => request({ provider }, `${path}/catalog`, "POST");
    try {
      expect((await request(draft)).status).toBe(200);
      const initial = await (await api.request(path)).json();
      expect(initial.providers[provider]).toMatchObject({
        model: draft.model,
        voice: draft.voice,
        keySource: "environment",
        catalogStatus: "built-in",
      });
      expect(initial.providers[provider].models.length).toBeGreaterThan(0);
      expect(calls).toBe(0);

      const refreshed = await refresh();
      expect(refreshed.status).toBe(200);
      const body = await refreshed.text();
      expect(body).not.toContain("fixture-env-only-key");
      const catalog = JSON.parse(body).providers[provider];
      expect(catalog).toMatchObject({
        model: draft.model,
        voice: draft.voice,
        catalogStatus: "available",
        replacementModel: "fixture/new-model",
      });
      expect(catalog.models).toContainEqual(
        expect.objectContaining({
          id: "fixture/new-model",
          label: "Новая модель",
          source: "api",
          voices: [{ id: "new-voice", label: "Новый голос" }],
        }),
      );
      expect(catalog.models.some((model: { id: string }) => model.id === "fixture/stt")).toBe(
        false,
      );
      expect((await (await api.request(path)).json()).providers[provider]).toEqual(catalog);
      expect(calls).toBe(1);

      metadata = false;
      const fallback = (await (await refresh()).json()).providers[provider];
      expect(fallback).toMatchObject({
        model: draft.model,
        voice: draft.voice,
        catalogStatus: "unavailable",
      });
      expect(fallback.replacementModel).toBeUndefined();
      expect(fallback.models).toEqual(initial.providers[provider].models);
      expect(calls).toBe(2);
    } finally {
      transport.mockRestore();
      if (previousDirectory === undefined) delete process.env.BESTGEN_STATE_DIR;
      else process.env.BESTGEN_STATE_DIR = previousDirectory;
      if (previousKey === undefined) delete process.env[envName];
      else process.env[envName] = previousKey;
      await rm(directory, { recursive: true, force: true });
    }
  },
);

test.each([
  ["routerai", "ROUTERAI_API_KEY", "https://routerai.ru/api/v1/audio/speech", undefined],
  ["polza", "POLZA_API_KEY", "https://polza.ai/api/v1/audio/speech", "mp3"],
] as const)(
  "Studio authorizes %s with only the environment key and hides transport errors",
  async (provider, envName, url, format) => {
    const directory = await mkdtemp(join(tmpdir(), "bestgen-settings-env-"));
    const previousDirectory = process.env.BESTGEN_STATE_DIR;
    const previousKey = process.env[envName];
    process.env.BESTGEN_STATE_DIR = directory;
    process.env[envName] = "fixture-env-transport-key";
    let failure = false;
    const transport = spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(
        async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
          const req = new Request(input, init);
          expect(req.url).toBe(url);
          expect(req.headers.get("authorization")).toBe("Bearer fixture-env-transport-key");
          const payload = await req.json();
          expect(payload).toMatchObject({ model: "fixture/tts", voice: "fixture-voice" });
          expect(payload.response_format).toBe(format);
          if (failure) throw new Error("transport exposed fixture-env-transport-key");
          return new Response(fixtureMp3(), { headers: { "content-type": "audio/mpeg" } });
        },
        { preconnect: fetch.preconnect },
      ),
    );
    const draft = { provider, model: "fixture/tts", voice: "fixture-voice", includeAudio: true };
    const check = () => request(draft, `${path}/check`, "POST");
    try {
      const checked = await check();
      expect(checked.status).toBe(200);
      expect(await checked.json()).toMatchObject({ audioMime: "audio/mpeg" });
      expect(transport).toHaveBeenCalledTimes(1);

      failure = true;
      const rejected = await check();
      expect(rejected.status).toBe(422);
      expect(await rejected.text()).not.toContain("fixture-env-transport-key");
      expect(transport).toHaveBeenCalledTimes(2);
    } finally {
      transport.mockRestore();
      if (previousDirectory === undefined) delete process.env.BESTGEN_STATE_DIR;
      else process.env.BESTGEN_STATE_DIR = previousDirectory;
      if (previousKey === undefined) delete process.env[envName];
      else process.env[envName] = previousKey;
      await rm(directory, { recursive: true, force: true });
    }
  },
);
