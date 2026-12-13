import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api } from "../src/api";

test("a variant can snapshot studio settings and rejoin the current studio selection", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bestgen-narration-variant-"));
  const previous = process.env.BESTGEN_STATE_DIR;
  process.env.BESTGEN_STATE_DIR = join(folder, "state");
  const json = (method: string, value: object) => ({
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(value),
  });
  try {
    const gemini = { provider: "gemini", model: "gemini-3.8-flash-tts", voice: "Puck" };
    const polza = { provider: "polza", model: "openai/gpt-4o-mini-tts", voice: "coral" };
    expect((await api.request("/narration/settings", json("PUT", gemini))).status).toBe(200);
    const project = join(folder, "project");
    await Bun.write(
      join(project, "index.html"),
      `<main data-composition-id="clip" data-width="1080" data-height="1920" data-duration="4"></main>`,
    );
    const opened = await api.request("/projects/open", json("POST", { folder: project }));
    expect(opened.status).toBe(200);
    const { projectId } = await opened.json();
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
