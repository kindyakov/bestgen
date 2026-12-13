import { childEnvironment } from "@bestgen/child-env";
import { expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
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
  let canDelete = true;
  let readable = false;
  const get = spyOn(Bun.secrets, "get").mockImplementation(async ({ name }) => {
    return readable ? (secrets.get(name) ?? null) : null;
  });
  const set = spyOn(Bun.secrets, "set").mockImplementation(async ({ name, value }) => {
    secrets.set(name, value);
  });
  const remove = spyOn(Bun.secrets, "delete").mockImplementation(async ({ name }) => {
    if (!canDelete) throw new Error("credential service unavailable");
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

    canDelete = false;
    const incomplete = await request({ ...draft, removeKey: true });
    expect(incomplete.status).toBe(422);
    const failure = await incomplete.text();
    expect(failure).toContain("Повторите удаление");
    expect(failure).not.toContain(newKey);
    expect([...secrets.values()]).toContain(newKey);

    canDelete = true;
    const removed = await request({ ...draft, removeKey: true });
    expect(removed.status).toBe(200);
    expect(secrets.size).toBe(0);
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

const apiModule = pathToFileURL(join(import.meta.dir, "../src/api.ts")).href;

test("two API processes sharing state serialize migration and removal", async () => {
  const directory = await mkdtemp(join(tmpdir(), "bestgen-settings-concurrent-"));
  const previous = process.env.BESTGEN_STATE_DIR;
  const draft = { provider: "routerai", model: "fixture/old-model", voice: "old-voice" };
  const ready = join(directory, "migrating");
  const resume = join(directory, "resume");
  const staleFile = join(directory, "narration-settings-203abc1f-e015-4058-9835-e512ec59d036.tmp");
  const otherFile = join(directory, "narration-settings-unrelated.tmp");
  await Bun.write(
    join(directory, userFiles.settings),
    JSON.stringify({
      provider: draft.provider,
      providers: { routerai: { ...draft, apiKey: "fixture-old-plaintext" } },
    }),
  );
  await Bun.write(staleFile, "fixture-old-plaintext");
  await Bun.write(otherFile, "keep");
  const migration = Bun.spawn(
    [
      process.execPath,
      "--no-env-file",
      "-e",
      `
    import { api } from ${JSON.stringify(apiModule)};
    const secrets = new Map();
    Bun.secrets = {
      ...Bun.secrets,
      set: async ({ name, value }) => {
        await Bun.write(process.env.FIXTURE_READY, "");
        while (!(await Bun.file(process.env.FIXTURE_RESUME).exists())) await Bun.sleep(15);
        secrets.set(name, value);
      },
      get: async ({ name }) => secrets.get(name) ?? null,
    };
    const response = await api.request("/narration/settings");
    process.exitCode = response.ok ? 0 : 1;
  `,
    ],
    {
      env: {
        ...childEnvironment(),
        BESTGEN_STATE_DIR: directory,
        FIXTURE_READY: ready,
        FIXTURE_RESUME: resume,
      },
      stdout: "ignore",
      timeout: 5000,
    },
  );
  const deleted = spyOn(Bun.secrets, "delete").mockResolvedValue(false);
  process.env.BESTGEN_STATE_DIR = directory;
  try {
    const deadline = Date.now() + 4000;
    while (
      !(await Bun.file(ready).exists()) &&
      migration.exitCode === null &&
      Date.now() < deadline
    )
      await Bun.sleep(15);
    expect(await Bun.file(ready).exists()).toBe(true);
    expect(await Bun.file(staleFile).exists()).toBe(false);
    expect(await Bun.file(otherFile).text()).toBe("keep");
    const removal = Promise.resolve(request({ ...draft, removeKey: true }));
    const completedWhileMigrating = await Promise.race([
      removal.then(() => true),
      Bun.sleep(100).then(() => false),
    ]);
    await Bun.write(resume, "");
    expect(await migration.exited).toBe(0);
    expect((await removal).status).toBe(200);
    expect(completedWhileMigrating).toBe(false);
    const response = await (await api.request(path)).json();
    expect(response.providers.routerai.keySource).not.toBe("local");
    expect(deleted).toHaveBeenCalledTimes(1);
  } finally {
    migration.kill();
    await migration.exited;
    deleted.mockRestore();
    if (previous === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
}, 10_000);

test("an interrupted key replacement is cleaned up by the next API process", async () => {
  const directory = await mkdtemp(join(tmpdir(), "bestgen-settings-interrupted-"));
  const previous = process.env.BESTGEN_STATE_DIR;
  const capture = join(directory, "candidate");
  process.env.BESTGEN_STATE_DIR = directory;
  const deleted = spyOn(Bun.secrets, "delete").mockResolvedValue(true);
  try {
    const child = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        "-e",
        `
      import { api } from ${JSON.stringify(apiModule)};
      Bun.secrets = {
        ...Bun.secrets,
        set: async ({ name }) => {
          await Bun.write(process.env.FIXTURE_CAPTURE, name);
          process.exit(23);
        },
      };
      await api.request("/narration/settings", {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider: "routerai", model: "fixture/candidate-model", voice: "fixture-voice", apiKey: "fixture-candidate-key" }),
      });
    `,
      ],
      {
        env: { ...childEnvironment(), BESTGEN_STATE_DIR: directory, FIXTURE_CAPTURE: capture },
        stdout: "ignore",
        timeout: 5000,
      },
    );
    expect(await child.exited).toBe(23);
    const candidate = await Bun.file(capture).text();
    const response = await api.request(path);
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain("fixture/candidate-model");
    expect(deleted).toHaveBeenCalledWith({ service: "Bestgen Narration", name: candidate });
    expect((await api.request(path)).status).toBe(200);
    expect(deleted).toHaveBeenCalledTimes(1);
  } finally {
    deleted.mockRestore();
    if (previous === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
}, 10_000);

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
    const documentedModels =
      provider === "routerai"
        ? [
            { id: "google/gemini-3.8-flash-tts" },
            { id: "google/gemini-3.8-flash-lite-tts", supported_parameters: ["speed"] },
          ]
        : [{ id: "openai/gpt-4o-mini-tts", type: "tts" }];
    const instructionsParameter =
      provider === "routerai" ? "speech_metadata.style" : "instructions";
    let calls = 0;
    let catalogResult: "tts" | "stt" | "empty" | "failed" = "tts";
    const transport = spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(
        async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
          const req = new Request(input, init);
          expect(req.url).toBe(url);
          expect(req.headers.get("authorization")).toBe("Bearer fixture-env-only-key");
          calls++;
          if (catalogResult === "failed") return new Response(null, { status: 503 });
          const nonSpeech = { id: draft.model, name: "Распознавание", type: "stt" };
          return Response.json({
            data:
              catalogResult === "tts"
                ? [
                    {
                      id: "fixture/new-model",
                      name: "Новая модель",
                      type: "tts",
                      endpoints: ["/api/v1/audio/speech"],
                      voices: [{ id: "new-voice", name: "Новый голос" }],
                      supported_parameters: [
                        "voice",
                        "speed",
                        "unsupported",
                        "fixture-env-only-key",
                      ],
                    },
                    nonSpeech,
                    {
                      id: "fixture/advertised-features",
                      type: "tts",
                      supported_parameters: [instructionsParameter, "speakers"],
                    },
                    ...documentedModels,
                    { id: "fixture-ignored-key", name: "fixture-env-only-key", type: "tts" },
                  ]
                : catalogResult === "stt"
                  ? [nonSpeech]
                  : [],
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
      expect(
        initial.providers[provider].models.every(
          (entry: { capabilities: { dialogue: boolean } }) => !entry.capabilities.dialogue,
        ),
      ).toBe(true);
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
          capabilities: {
            parameters: ["voice", "speed"],
            instructions: false,
            dialogue: false,
            audioTags: false,
            transcription: true,
          },
        }),
      );
      expect(catalog.models).toContainEqual(
        expect.objectContaining({
          id: "fixture/advertised-features",
          capabilities: expect.objectContaining({
            parameters: ["voice", instructionsParameter],
            instructions: true,
            dialogue: false,
          }),
        }),
      );
      if (provider === "routerai") {
        expect(catalog.models).toContainEqual(
          expect.objectContaining({
            id: "google/gemini-3.8-flash-tts",
            capabilities: expect.objectContaining({
              parameters: ["voice", "response_format", "speech_metadata.style"],
              instructions: true,
              dialogue: false,
              audioTags: true,
            }),
          }),
        );
        expect(catalog.models).toContainEqual(
          expect.objectContaining({
            id: "google/gemini-3.8-flash-lite-tts",
            capabilities: expect.objectContaining({
              parameters: ["voice", "response_format", "speech_metadata.style"],
              instructions: true,
              dialogue: false,
            }),
          }),
        );
      } else {
        expect(catalog.models).toContainEqual(
          expect.objectContaining({
            id: "openai/gpt-4o-mini-tts",
            capabilities: expect.objectContaining({
              parameters: expect.arrayContaining(["instructions", "speed"]),
              instructions: true,
              dialogue: false,
            }),
          }),
        );
      }
      expect(catalog.models.some((model: { id: string }) => model.id === "fixture/stt")).toBe(
        false,
      );
      expect((await (await api.request(path)).json()).providers[provider]).toEqual(catalog);
      expect(calls).toBe(1);

      for (const result of ["stt", "empty"] as const) {
        catalogResult = result;
        const empty = (await (await refresh()).json()).providers[provider];
        expect(empty).toMatchObject({
          model: draft.model,
          voice: draft.voice,
          catalogStatus: "available",
        });
        expect(empty.replacementModel).toBeUndefined();
        expect(empty.models).toEqual(initial.providers[provider].models);
      }

      catalogResult = "failed";
      const fallback = (await (await refresh()).json()).providers[provider];
      expect(fallback).toMatchObject({
        model: draft.model,
        voice: draft.voice,
        catalogStatus: "unavailable",
      });
      expect(fallback.replacementModel).toBeUndefined();
      expect(fallback.models).toEqual(initial.providers[provider].models);
      expect(calls).toBe(4);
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
