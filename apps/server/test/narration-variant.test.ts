import { expect, spyOn, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { childEnvironment } from "@bestgen/child-env";
import { api } from "../src/api";
import { startAgentVoice } from "../src/features/agent-turns/narration/bridge";

const json = (method: string, value: object) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(value),
});

async function open(folder: string) {
  const opened = await api.request("/projects/open", json("POST", { folder }));
  expect(opened.status).toBe(200);
  return opened.json() as Promise<{ projectId: string; folder: string }>;
}

test("a variant can snapshot studio settings and rejoin the current studio selection", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-narration-variant-"));
  const previous = process.env.BESTGEN_STATE_DIR;
  process.env.BESTGEN_STATE_DIR = join(folder, "state");
  try {
    const gemini = { provider: "gemini", model: "gemini-3.8-flash-tts", voice: "Puck" };
    const polza = { provider: "polza", model: "openai/gpt-4o-mini-tts", voice: "coral" };
    expect((await api.request("/narration/settings", json("PUT", gemini))).status).toBe(200);
    const project = join(folder, "project");
    await mkdir(project);
    const { projectId } = await open(project);
    const path = `/projects/${projectId}/narration/settings`;
    expect(await (await api.request(path)).json()).toMatchObject({
      mode: "inherit",
      effective: gemini,
    });
    expect(await (await api.request(path, json("PUT", { mode: "custom" }))).json()).toMatchObject({
      mode: "custom",
      effective: gemini,
    });
    expect((await api.request("/narration/settings", json("PUT", polza))).status).toBe(200);
    expect(await (await api.request(path)).json()).toMatchObject({
      mode: "custom",
      effective: gemini,
    });
    expect(await (await api.request(path, json("PUT", { mode: "inherit" }))).json()).toMatchObject({
      mode: "inherit",
      effective: polza,
    });
  } finally {
    if (previous === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = previous;
    await rm(folder, { recursive: true, force: true });
  }
});

test("a recording retains its actual settings when the variant is changed, duplicated, and transferred", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-narration-recording-"));
  const state = process.env.BESTGEN_STATE_DIR;
  const previousKey = process.env.GEMINI_API_KEY;
  const key = "fixture-local-installation-key";
  process.env.BESTGEN_STATE_DIR = join(folder, "state");
  process.env.GEMINI_API_KEY = key;
  const voice = {
    provider: "gemini",
    model: "gemini-3.8-flash-tts",
    voice: "Puck",
    instructions: "Доброжелательно, без спешки.",
  };
  let expectedVoice = voice.voice;
  const studio = { provider: "polza", model: "openai/gpt-4o-mini-tts", voice: "coral" };
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const request = new Request(input, init);
        expect(request.url).toBe("https://generativelanguage.googleapis.com/v1beta/interactions");
        expect(request.headers.get("x-goog-api-key")).toBe(key);
        expect(await request.json()).toMatchObject({
          model: voice.model,
          generation_config: { speech_config: [{ voice: expectedVoice }] },
          input: [{ content: [{ annotations: [{ style: voice.instructions }] }] }],
        });
        return Response.json({
          status: "completed",
          steps: [
            {
              type: "model_output",
              content: [
                {
                  type: "audio",
                  mime_type: "audio/l16;rate=24000",
                  data: Buffer.alloc(24_000, 1).toString("base64"),
                },
              ],
            },
          ],
        });
      },
      { preconnect: fetch.preconnect },
    ),
  );
  try {
    const project = join(folder, "project");
    await mkdir(project);
    const { projectId } = await open(project);
    expect((await api.request("/narration/settings", json("PUT", studio))).status).toBe(200);
    const path = `/projects/${projectId}/narration/settings`;
    const set = (settings: object) => api.request(path, json("PUT", { mode: "custom", settings }));
    expect((await set({ ...voice, apiKey: key })).status).toBe(400);
    expect((await set(voice)).status).toBe(200);
    expect(transport).not.toHaveBeenCalled();

    await Bun.write(join(project, "narration.md"), "Привет, мир.");
    const synthesized = await api.request(`/projects/${projectId}/narration/synthesize`, {
      method: "POST",
    });
    expect(synthesized.status).toBe(200);
    const first = await (await api.request(path)).json();
    expect(first).toMatchObject({
      effective: { ...voice, hasKey: true },
      recording: { ...voice, duration: 0.5, settingsChanged: false },
    });
    const index = await readFile(join(project, "index.html"), "utf8");
    const wavFolder = join(project, "assets", "narration");
    const [wav] = await readdir(wavFolder);
    if (!wav) throw new Error("Синтез не сохранил WAV.");
    const audio = await readFile(join(wavFolder, wav));
    const changed = { ...voice, voice: "Kore" };
    expect((await set(changed)).status).toBe(200);

    const duplicate = await api.request(
      `/projects/${projectId}/variants`,
      json("POST", {
        name: "Копия",
        mode: "duplicate",
      }),
    );
    expect(duplicate.status).toBe(200);
    const copy = await duplicate.json();
    const readSettings = async (id: string) => {
      const response = await api.request(`/projects/${id}/narration/settings`);
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).not.toContain(key);
      return JSON.parse(body);
    };
    expect(await readSettings(copy.projectId)).toMatchObject({
      mode: "custom",
      effective: changed,
      recording: { ...voice, duration: 0.5, settingsChanged: true },
    });
    expect((await set({ ...voice, voice: "Aoede" })).status).toBe(200);
    expect((await readSettings(copy.projectId)).effective).toMatchObject(changed);
    expect(await readFile(join(project, "index.html"), "utf8")).toBe(index);
    expect(await readFile(join(copy.folder, "assets", "narration", wav))).toEqual(audio);

    const workspace = join(folder, "agent");
    await mkdir(workspace);
    const bridge = await startAgentVoice(workspace, randomUUID(), undefined, project);
    try {
      const agent = Bun.spawn([process.execPath, bridge.helper, "--variant"], {
        cwd: workspace,
        env: childEnvironment(),
        stdout: "pipe",
        timeout: 5000,
      });
      const [exit, output] = await Promise.all([agent.exited, new Response(agent.stdout).text()]);
      expect(exit).toBe(0);
      expect(output).not.toContain(key);
      expect(JSON.parse(output)).toEqual({ variant: await readSettings(projectId) });
      expect(transport).toHaveBeenCalledTimes(1);

      expectedVoice = "Aoede";
      await Bun.write(
        join(workspace, "lines.json"),
        JSON.stringify({
          lines: [{ id: "intro", text: "Диктор говорит из чата." }],
        }),
      );
      const synthesize = Bun.spawn([process.execPath, bridge.helper, "lines.json"], {
        cwd: workspace,
        env: childEnvironment(),
        stdout: "pipe",
        timeout: 5000,
      });
      const [code, generated] = await Promise.all([
        synthesize.exited,
        new Response(synthesize.stdout).text(),
      ]);
      expect(code).toBe(0);
      expect(generated).not.toContain(key);
      expect(JSON.parse(generated)).toMatchObject({
        lines: [{ id: "intro", voice: "Aoede", duration: 0.5 }],
      });
    } finally {
      await bridge.close();
    }
    expect(transport).toHaveBeenCalledTimes(2);

    const transferred = join(folder, "transferred");
    await cp(copy.folder, transferred, { recursive: true });
    const entries = await readdir(transferred, { recursive: true });
    for (const entry of entries.filter((entry) => /\.(json|html|md)$/.test(entry))) {
      expect(await readFile(join(transferred, entry), "utf8")).not.toContain(key);
    }
    process.env.BESTGEN_STATE_DIR = join(folder, "different-local-installation");
    delete process.env.GEMINI_API_KEY;
    expect(await readSettings((await open(transferred)).projectId)).toMatchObject({
      mode: "custom",
      effective: { ...changed, hasKey: false },
      recording: { ...voice, duration: 0.5, settingsChanged: true },
    });
  } finally {
    transport.mockRestore();
    if (state === undefined) delete process.env.BESTGEN_STATE_DIR;
    else process.env.BESTGEN_STATE_DIR = state;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    await rm(folder, { recursive: true, force: true });
  }
});
