import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../src/api";
import { startAgentVoice } from "../src/features/agent-turns/narration/bridge";
import { createVoiceClips } from "../src/features/narration/takes/voices";
import { saveNarrationSettings } from "../src/features/narration/providers/settings/studio";
import { fixtureMp3 } from "./speech-fixture";

test.each([
  ["routerai", "ROUTERAI_API_KEY", "https://routerai.ru/api/v1/audio/speech", undefined, "wav"],
  ["polza", "POLZA_API_KEY", "https://polza.ai/api/v1/audio/speech", "mp3", "mp3"],
] as const)(
  "the agent generates independent %s clips with a different model and voice for each",
  async (provider, envName, endpoint, format, replyExtension) => {
    const directory = await mkdtemp(join(tmpdir(), "bestgen-agent-voice-"));
    const previous = process.env.BESTGEN_STATE_DIR;
    const previousKey = process.env[envName];
    process.env.BESTGEN_STATE_DIR = join(directory, "state");
    process.env[envName] = "test-voice-key";
    const workspace = join(directory, "workspace");
    const composition = '<main data-composition-id="main"></main>';
    const gemini = "google/gemini-3.8-flash-lite-tts";
    let bridge: Awaited<ReturnType<typeof startAgentVoice>> | undefined;
    try {
      await Bun.write(join(workspace, "index.html"), composition, { createPath: true });
      await saveNarrationSettings({
        provider,
        model: "test/default-model",
        voice: "default-voice",
      });
      const calls: { input: string; model: string; voice: string }[] = [];
      const transport = Object.assign(
        async (input: Parameters<typeof fetch>[0]) => {
          expect(input).toBeInstanceOf(Request);
          const request = input as Request;
          const { input: text, model, voice, response_format } = await request.json();
          const body = { input: text, model, voice };
          calls.push(body);
          expect(request.url).toBe(endpoint);
          expect(response_format).toBe(format);
          expect(request.headers.get("authorization")).toBe("Bearer test-voice-key");
          if (body.voice === "invalid") return new Response(null, { status: 422 });
          if (body.model === gemini && replyExtension === "wav")
            return new Response(new Uint8Array(24_000), {
              headers: { "content-type": "audio/pcm" },
            });
          return new Response(fixtureMp3(calls.length + 4), {
            headers: { "content-type": "audio/mpeg" },
          });
        },
        { preconnect: fetch.preconnect },
      );
      bridge = await startAgentVoice(workspace, randomUUID(), (folder, lines, signal) =>
        createVoiceClips(folder, lines, signal, transport),
      );
      await writeFile(
        join(workspace, ".bestgen-lines.json"),
        JSON.stringify({
          lines: [
            { id: "intro", text: "Начало" },
            { id: "unsupported", text: "Ошибка", model: "test/other-model", voice: "invalid" },
            { id: "reply", text: "Ответ", model: gemini, voice: "Orus" },
          ],
        }),
      );
      const command = Bun.spawn([process.execPath, bridge.helper, ".bestgen-lines.json"], {
        cwd: workspace,
        stdout: "pipe",
        stderr: "pipe",
        timeout: 5000,
      });
      const [exit, output, error] = await Promise.all([
        command.exited,
        new Response(command.stdout).text(),
        new Response(command.stderr).text(),
      ]);
      expect(error).toBe("");
      expect(exit).toBe(0);
      const result = JSON.parse(output).lines;
      expect(calls).toEqual([
        {
          input: "Начало",
          model: "test/default-model",
          voice: "default-voice",
        },
        { input: "Ошибка", model: "test/other-model", voice: "invalid" },
        { input: "Ответ", model: gemini, voice: "Orus" },
      ]);
      expect(result[0]).toMatchObject({
        id: "intro",
        model: "test/default-model",
        voice: "default-voice",
      });
      expect(result[1]).toMatchObject({ id: "unsupported", error: expect.stringContaining("422") });
      expect(result[2]).toMatchObject({
        id: "reply",
        model: gemini,
        voice: "Orus",
        ...(replyExtension === "wav" ? { duration: 0.5 } : {}),
      });
      expect(result[0].file).not.toBe(result[2].file);
      expect(result[0].file).toMatch(/^assets\/narration\/.+\.mp3$/);
      expect(result[2].file).toMatch(/^assets\/narration\/.+/);
      expect(result[2].file.endsWith("." + replyExtension)).toBe(true);
      for (const clip of [result[0], result[2]]) {
        expect(clip.duration).toBeGreaterThan(0);
        expect(await Bun.file(join(workspace, clip.file)).exists()).toBe(true);
      }
      expect(await readFile(join(workspace, "index.html"), "utf8")).toBe(composition);
    } finally {
      await bridge?.close();
      if (previousKey === undefined) delete process.env[envName];
      else process.env[envName] = previousKey;
      if (previous === undefined) delete process.env.BESTGEN_STATE_DIR;
      else process.env.BESTGEN_STATE_DIR = previous;
      await rm(directory, { recursive: true, force: true });
    }
  },
);

test("closing the agent turn cancels a voice request in progress", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "bestgen-agent-voice-cancel-"));
  const started = Promise.withResolvers<AbortSignal>();
  const bridge = await startAgentVoice(workspace, randomUUID(), (_folder, _lines, signal) => {
    started.resolve(signal);
    return new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  });
  try {
    await writeFile(
      join(workspace, ".bestgen-lines.json"),
      JSON.stringify({ lines: [{ id: "intro", text: "Начало" }] }),
    );
    const command = Bun.spawn([process.execPath, bridge.helper, ".bestgen-lines.json"], {
      cwd: workspace,
      stdout: "pipe",
      stderr: "pipe",
      timeout: 5000,
    });
    const signal = await Promise.race([
      started.promise,
      command.exited.then(() => {
        throw new Error("Cannot start voice command.");
      }),
    ]);
    await bridge.close();
    expect(signal.aborted).toBe(true);
    expect(await command.exited).toBe(1);
    expect(await Bun.file(join(workspace, bridge.helper)).exists()).toBe(false);
  } finally {
    await bridge.close();
    await rm(workspace, { recursive: true, force: true });
  }
});

test("the agent reads the same narration connection and model catalog as Studio without exposing keys", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "bestgen-agent-catalog-"));
  const previousDirectory = process.env.BESTGEN_STATE_DIR;
  const previousEnvironmentKey = process.env.POLZA_API_KEY;
  process.env.BESTGEN_STATE_DIR = join(workspace, "state");
  process.env.POLZA_API_KEY = "fixture-agent-environment-key";
  const bridge = await startAgentVoice(workspace, randomUUID());
  try {
    const command = Bun.spawn([process.execPath, bridge.helper, "--settings"], {
      cwd: workspace,
      stdout: "pipe",
      stderr: "pipe",
      timeout: 5000,
    });
    const [exit, output] = await Promise.all([command.exited, new Response(command.stdout).text()]);
    expect(exit).toBe(0);
    expect(output).not.toContain("fixture-agent-environment-key");
    const settings = await (await api.request("/narration/settings")).json();
    expect(JSON.parse(output)).toEqual({ settings });
    expect(settings.providers.polza).toMatchObject({
      hasKey: true,
      keySource: "environment",
      defaultModel: "openai/gpt-4o-mini-tts",
    });
  } finally {
    await bridge.close();
    if (previousDirectory === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = previousDirectory;
    if (previousEnvironmentKey === undefined) delete process.env.POLZA_API_KEY;
    else process.env.POLZA_API_KEY = previousEnvironmentKey;
    await rm(workspace, { recursive: true, force: true });
  }
});

test("the agent reads narration fragments before starting synthesis", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "bestgen-agent-fragments-"));
  await writeFile(join(workspace, "index.html"), '<main data-composition-id="main"></main>');
  await writeFile(join(workspace, "narration.md"), "Kubernetes.");
  const bridge = await startAgentVoice(workspace, randomUUID());
  try {
    const command = Bun.spawn([process.execPath, bridge.helper, "--fragments"], {
      cwd: workspace,
      stdout: "pipe",
      stderr: "pipe",
      timeout: 5000,
    });
    const [exit, output] = await Promise.all([command.exited, new Response(command.stdout).text()]);
    expect(exit).toBe(0);
    expect(JSON.parse(output)).toMatchObject({
      fragments: [
        { text: "Kubernetes.", synthesisText: "Kubernetes.", status: "missing", takes: [] },
      ],
    });
  } finally {
    await bridge.close();
    await rm(workspace, { recursive: true, force: true });
  }
});
