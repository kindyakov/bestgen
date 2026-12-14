import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveVoiceSamples, voiceSamples } from "../../apps/server/test/interactive-voice-fixture";
import { interactiveButtons } from "../../packages/interactive-chat/src/catalog";
import {
  styleDocument,
  surfaceComponents,
  type InteractiveValues,
} from "../../packages/interactive-chat/src/message";
import { storyboardReplyText } from "../../packages/interactive-chat/src/storyboard";
import type { ChatState, ChatMessage } from "../../packages/workerdeck/src/chat";

const checkout = join(import.meta.dir, "../..");
const resume = process.env.BESTGEN_ACCEPTANCE_RESUME;
const root =
  resume ?? (await mkdtemp(join(process.env.BESTGEN_ACCEPTANCE_TMP ?? tmpdir(), "a2ui73-")));
const state = join(root, "state");
const port = Number(process.env.BESTGEN_ACCEPTANCE_PORT ?? 13730);
const api = `http://127.0.0.1:${port}`;
const model = process.env.BESTGEN_ACCEPTANCE_MODEL ?? "gpt-5.6-luna";
const composition = `<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body>
<main data-composition-id="main" data-start="0" data-duration="4" data-width="1920" data-height="1080" data-no-timeline>
<section id="intro" data-hf-id="intro" class="clip" data-bestgen-scene="Water" data-start="0" data-duration="2" data-track-index="0"><h1>Evaporation</h1></section>
<section id="outro" data-hf-id="outro" class="clip" data-bestgen-scene="Water" data-start="2" data-duration="2" data-track-index="0"><h1>Rain</h1></section>
</main></body></html>`;
const env = {
  ...process.env,
  NODE_ENV: "production",
  BESTGEN_STATE_DIR: state,
  BESTGEN_USE_INSTALLED_AGENTS: "1",
  BESTGEN_API_PORT: String(port),
  BESTGEN_STUDIO_PORT: String(port + 1),
  BESTGEN_STUDIO_ORIGIN: `http://127.0.0.1:${port + 1}`,
  BESTGEN_WORKERDECK_PORT: String(port + 2),
  GEMINI_API_KEY: "",
  ROUTERAI_API_KEY: "",
  POLZA_API_KEY: "",
};

let server: ReturnType<typeof Bun.spawn>;
let starts = 0;
async function start() {
  assert(
    !(await fetch(api + "/health").catch(() => undefined)),
    "Acceptance API port already in use",
  );
  assert(
    !(await fetch(`http://127.0.0.1:${port + 2}`).catch(() => undefined)),
    "Acceptance WorkerDeck port already in use",
  );
  const logfile = Bun.file(join(root, `server-${process.pid}-${++starts}.log`));
  server = Bun.spawn([process.execPath, "--no-env-file", "apps/server/src/index.ts"], {
    cwd: checkout,
    env,
    stdout: logfile,
    stderr: logfile,
    windowsHide: true,
  });
  console.log("SERVER", root, server.pid);
  await wait(
    "Bestgen API",
    async () => (await fetch(api + "/health").catch(() => undefined))?.ok || undefined,
    30_000,
  );
}

async function stop() {
  if (server?.exitCode !== null) return;
  if (process.platform === "win32") {
    await Bun.spawn(["taskkill.exe", "/PID", String(server.pid), "/T", "/F"], {
      stdout: "ignore",
      stderr: "ignore",
      windowsHide: true,
    }).exited;
  } else {
    server.kill();
  }
  await server.exited;
}

async function wait<T>(
  label: string,
  read: () => Promise<T | undefined>,
  limit = 180_000,
): Promise<T> {
  const deadline = Date.now() + limit;
  while (Date.now() < deadline) {
    const result = await read();
    if (result !== undefined) return result;
    await Bun.sleep(350);
  }
  throw new Error(`Timed out: ${label}`);
}

async function request<T = ChatState>(path: string, body?: unknown, expected?: number): Promise<T> {
  const response = await fetch(
    api + path,
    body === undefined
      ? undefined
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  if (expected !== undefined ? response.status !== expected : !response.ok) {
    throw new Error(`${path} ${response.status}: ${await response.text()}`);
  }
  return response.json() as Promise<T>;
}

async function open(folder: string) {
  const { projectId } = await request<{ projectId: string }>("/projects/open", { folder });
  return `/projects/${projectId}/chat/codex`;
}

async function project(name: string) {
  const folder = join(root, name);
  const assets = join(folder, "assets");
  const fixtures = join(checkout, "apps/studio/public/project-template-previews");
  await mkdir(assets, { recursive: true });
  await Promise.all([
    Bun.write(join(folder, "index.html"), composition),
    Bun.write(join(folder, "scenario.md"), "The water cycle. Two scenes: evaporation and rain."),
    Bun.write(
      join(assets, "coast.html"),
      "<!doctype html><html><body><h1>Water cycle original</h1></body></html>",
    ),
    copyFile(join(fixtures, "bold-poster-1080.webp"), join(assets, "poster.webp")),
    copyFile(join(fixtures, "editorial-chart-1080.webp"), join(assets, "editorial.webp")),
    copyFile(join(fixtures, "swiss-grid-1080.webp"), join(assets, "swiss.webp")),
  ]);
  return { folder, chat: await open(folder) };
}

async function idle(chat: string) {
  return wait("Codex turn", async () => {
    const result = await request(chat);
    return result.running ? undefined : result;
  });
}

async function send(chat: string, text: string) {
  await request(`${chat}/send`, { text, model, reasoningEffort: "low" });
  return idle(chat);
}

type Card = ChatMessage & { interactive: NonNullable<ChatMessage["interactive"]> };
const cards = (chat: ChatState) =>
  chat.messages.filter((entry): entry is Card => "interactive" in entry && !!entry.interactive);

function card(chat: ChatState, surfaceId: string) {
  const entry = cards(chat).find((entry) => entry.interactive.surfaceId === surfaceId);
  assert(entry, `No ${surfaceId} surface. See local chat evidence.`);
  return entry;
}

async function capture(name: string, chat: ChatState) {
  const messages = chat.messages.filter((entry) => !("kind" in entry) || entry.kind !== "tool");
  await Bun.write(join(root, name + ".json"), JSON.stringify({ ...chat, messages }, null, 2));
  return chat;
}

function response(chat: ChatState, from: ChatState, pattern: RegExp) {
  const reply = chat.messages
    .slice(from.messages.length)
    .findLast((entry) => "role" in entry && entry.role === "agent" && pattern.test(entry.text));
  assert(
    reply && "text" in reply,
    `Missing Codex answer matching ${pattern}. See local chat evidence.`,
  );
  return reply.text;
}

async function answer(
  chat: string,
  entry: Card,
  action: string,
  values: InteractiveValues,
  shownText?: string,
) {
  await request(`${chat}/interactive`, { messageId: entry.id, action, values, shownText });
  const settled = await idle(chat);
  assert.deepEqual(cards(settled).find(({ id }) => id === entry.id)?.interactive.response, values);
  return settled;
}

const nextTurn =
  "Wait for the author's selection. Apply only the explicit follow-up edits in this disposable project. " +
  "Stay inside this synthetic project and do not read user-profile files or prior assistant memories. " +
  "Never call media generation, synthesis, downloads, or external services. Use built-in tools for filesystem edits.";

function publish(example: string) {
  return (
    `Read the installed bestgen-ui skill and obtain --example ${example} using its local helper. Adapt and publish with that helper. ` +
    "Write the A2UI source beside publish.mjs in its ignored working directory, leaving all project files unchanged in this turn. " +
    nextTurn
  );
}

const animation = {
  example: "animation",
  action: "submit",
  prompt:
    "Keep the example controls and surface ID. The target scene is intro. On selection edit only index.html: add data-motion-duration, data-motion-direction, and data-motion-smooth to the intro section with the selected values (string forms). Use a CSS transform animation on that section's heading using the selected direction and duration, and ease-in-out if smooth; keep the rest of the layout and outro. Include the line `ANIMATION <duration> <direction> <smooth> <scene ID>` in the reply, using the actual values from the user's selection.",
  values: { duration: 1.4, direction: "left", smooth: true },
  proof: /ANIMATION 1\.4 left true intro/,
  async check(folder: string) {
    const html = await Bun.file(join(folder, "index.html")).text();
    const intro = html.match(/<section\b[^>]*\bid="intro"[^>]*>/)?.[0] ?? "";
    for (const attr of [
      'data-motion-duration="1.4"',
      'data-motion-direction="left"',
      'data-motion-smooth="true"',
    ])
      assert(intro.includes(attr));
    assert(html.includes('id="outro"') && html.includes("<h1>Rain</h1>"));
    assert.match(html, /ease-in-out/);
    assert.match(html, /translateX\(/);
    assert.match(html, /1\.4s/);
    return "intro attributes and left/ease-in-out CSS";
  },
} as const;

const voice = {
  example: "voice",
  action: "submit",
  prompt: `Keep the surface ID and controls, replace all three demo samples and RadioGroup options with this inventory of local synthetic fixtures: ${JSON.stringify(voiceSamples)}. The first two WAV files are in the local test cache, the third is unavailable. On selection update only scenario.md by adding a line of the form Narration: PROVIDER/MODEL/VOICE, using the values in the confirmed selection, and reply with the exact added line, without generating audio.`,
  values: { choice: voiceSamples[1].sample, comment: "Спокойный темп для диктора." },
  proof: /Narration: routerai\/fixture-tts\/Puck/,
  async check(folder: string) {
    assert.match(await Bun.file(join(folder, "scenario.md")).text(), voice.proof);
    assert.equal(await Bun.file(join(folder, "index.html")).text(), composition);
    return "scenario.md contains routerai/fixture-tts/Puck";
  },
} as const;

const review = {
  example: "review",
  action: "submit_review",
  prompt:
    "Use the example IDs first, second, third and propose exactly these suggestions: first changes the intro h1 to Water rises; second changes the outro h1 to Water falls; third adds class high-contrast to the intro h1. On selection edit index.html with exactly the approved suggestions and report `REVIEW <approved IDs separated by commas>` in the reply. Do not edit the scenario.",
  values: { approved: { first: true, second: false, third: true } },
  proof: /REVIEW first,\s*third/,
  async check(folder: string) {
    const html = await Bun.file(join(folder, "index.html")).text();
    assert.match(html, /<h1 class="high-contrast">Water rises<\/h1>/);
    assert.match(html, /<h1>Rain<\/h1>/);
    return "first and third edits appear in index.html; outro heading stays Rain";
  },
} as const;

const storyboard = {
  example: "storyboard",
  action: "send_remark",
  prompt:
    "Use the montage `list_scenes` tool to verify scene IDs intro and outro, both named Water. Keep Tabs, ScenePreview, and TextField. Omit the Video from the example because there is no existing rough-cut asset. After approval change only the heading of the selected scene to the text of the comment, and report `STORYBOARD <scene ID> <new heading>`.",
  values: { sceneId: "outro", comment: "Rain closes the cycle" },
  proof: /STORYBOARD outro Rain closes the cycle/,
  async check(folder: string) {
    const html = await Bun.file(join(folder, "index.html")).text();
    assert.match(html, /id="outro"[^>]*><h1>Rain closes the cycle<\/h1>/);
    assert.match(html, /id="intro"[^>]*><h1>Evaporation<\/h1>/);
    return "only the second Water scene has heading Rain closes the cycle";
  },
} as const;

async function runScenario(
  scenario: typeof animation | typeof voice | typeof review | typeof storyboard,
) {
  const folder = join(root, scenario.example);
  const chat = resume ? await open(folder) : (await project(scenario.example)).chat;
  const published = await capture(
    `${scenario.example}-published`,
    resume
      ? await idle(chat)
      : await send(
          chat,
          `${publish(scenario.example)}\n\n${scenario.prompt} Put your follow-up instructions in the visible Event.userMessage of the button.`,
        ),
  );
  const [entry] = cards(published);
  assert(entry && cards(published).length === 1, `Expected one ${scenario.example} card`);
  assert.equal(await Bun.file(join(folder, "index.html")).text(), composition);
  assert.equal(
    await Bun.file(join(folder, "scenario.md")).text(),
    "The water cycle. Two scenes: evaporation and rain.",
  );
  if (scenario.example === "voice") {
    const nodes = surfaceComponents(entry.interactive.messages);
    assert.equal(nodes.filter(({ component }) => component === "Audio").length, 3);
    const snapshots = Object.values(entry.interactive.snapshots ?? {});
    assert.equal(snapshots.filter((snapshot) => "mediaId" in snapshot).length, 2);
    assert.equal(snapshots.filter((snapshot) => "unavailable" in snapshot).length, 1);
    for (const snapshot of snapshots) {
      if (!("mediaId" in snapshot)) continue;
      const sample = await fetch(`${api}${chat}/interactive-media/${snapshot.mediaId}`);
      assert.equal(sample.headers.get("content-type"), "audio/wav");
      assert.equal(
        Buffer.from(await sample.arrayBuffer())
          .subarray(0, 4)
          .toString(),
        "RIFF",
      );
    }
  }
  const rejected =
    scenario.example === "animation"
      ? { ...scenario.values, duration: 999 }
      : scenario.example === "voice"
        ? { ...scenario.values, choice: voiceSamples[2].sample }
        : scenario.example === "review"
          ? { approved: { foreign: true } }
          : { ...scenario.values, sceneId: "foreign" };
  await request(
    `${chat}/interactive`,
    { messageId: entry.id, action: scenario.action, values: rejected },
    422,
  );
  let shownText: string | undefined;
  if (scenario.example === "storyboard") {
    const buttons = interactiveButtons(surfaceComponents(entry.interactive.messages));
    const instruction = buttons.find(({ action }) => action.event.name === scenario.action)?.action
      .event.userMessage;
    assert(instruction && entry.interactive.scenes);
    shownText = storyboardReplyText(instruction, entry.interactive.scenes, scenario.values);
  }
  const completed = await capture(
    `${scenario.example}-answered`,
    await answer(chat, entry, scenario.action, scenario.values, shownText),
  );
  const reply = response(completed, published, scenario.proof);
  const effect = await scenario.check(folder);
  console.log("PASS", scenario.example, JSON.stringify({ values: scenario.values, reply, effect }));
}

const styleFiles =
  "Use assets/coast.html, assets/poster.webp, assets/editorial.webp and assets/swiss.webp, as in the example. " +
  "Keep `atlas`, `poster`, and `editorial` as the three choice IDs. Keep the registered ApplyStyle in `titles` and omit it in `concepts`. " +
  'Use `RadioGroup(id="options", ...)` for the group and `submit` for the button. ' +
  "The final submission instruction is to reply with `STYLE <choice ID>` followed by the exact comment and leave the project's files as saved by Bestgen. " +
  "Both cards refer to the water cycle and each heading must distinguish the two topics.";

async function snapshots(chat: string, entry: Card) {
  const hashes: Record<string, string> = {};
  for (const [key, media] of Object.entries(entry.interactive.snapshots ?? {})) {
    assert("mediaId" in media, `Missing snapshot: ${key}`);
    const result = await fetch(`${api}${chat}/interactive-media/${media.mediaId}`);
    assert(result.ok);
    hashes[key] = Bun.hash(await result.arrayBuffer()).toString();
  }
  assert(Object.keys(hashes).length >= 3);
  return hashes;
}

async function prepareStyle() {
  const { chat, folder } = await project("style");
  const design = Bun.file(join(folder, "design.md"));
  const initialDesign = (await design.exists()) ? await design.text() : undefined;
  const unchanged = async () =>
    assert.equal((await design.exists()) ? await design.text() : undefined, initialDesign);
  const empty = await request(chat);
  const fallback = await capture(
    "style-text",
    await send(
      chat,
      "Reply with this plain text only, TEXT-FALLBACK WATER, without any UI or project edits.",
    ),
  );
  response(fallback, empty, /TEXT-FALLBACK WATER/);
  assert.equal(cards(fallback).length, 0);

  const published = await capture(
    "style-published",
    await send(
      chat,
      `${publish("style")}\n${styleFiles}\n` +
        "Publish two separate cards in the same turn called `concepts` and `titles`. `concepts` compares layout, `titles` compares typographic treatment. " +
        "Use the same submit instruction for both. Publish each source with a separate invocation of the local helper.",
    ),
  );
  const concepts = card(published, "concepts");
  const titles = card(published, "titles");
  const originalSnapshots = await snapshots(chat, titles);
  await unchanged();
  const projectPath = chat.replace(/\/chat\/codex$/, "");
  const duplicate = await request<{ projectId: string; folder: string }>(
    projectPath + "/variants",
    { name: "Control variant", mode: "duplicate" },
  );
  const otherChat = `/projects/${duplicate.projectId}/chat/codex`;
  assert.equal((await request(otherChat)).messages.length, 0);
  await request(
    `${otherChat}/interactive`,
    { messageId: titles.id, action: "submit", values: { choice: "poster", comment: "Isolation" } },
    422,
  );

  await stop();
  await start();
  assert.equal(await open(folder), chat);
  assert.equal(await open(duplicate.folder), otherChat);
  const afterRestart = await capture("style-restored", await request(chat));
  assert.deepEqual(cards(afterRestart), cards(published));
  response(afterRestart, empty, /TEXT-FALLBACK WATER/);
  await Bun.write(
    join(folder, "assets/coast.html"),
    "<!doctype html><html><body><h1>Replaced original</h1></body></html>",
  );
  await copyFile(join(folder, "assets/swiss.webp"), join(folder, "assets/poster.webp"));
  assert.deepEqual(await snapshots(chat, titles), originalSnapshots);

  const updated = await capture(
    "style-updated",
    await send(
      chat,
      'Update only the existing `concepts` card using Express `surface("concepts", update=true)`. Keep `titles` unchanged. ' +
        "First deliberately publish an invalid patch with `options = AcceptanceUnknownComponent()` and verify that the local command rejects it. " +
        'Then replace it with a valid patch defining only `options = RadioGroup(label="Updated concepts", ' +
        'options=[{label: "Atlas", value: "atlas"}, {label: "Editorial", value: "editorial"}], value=$/choice)' +
        ". This removes `poster` only from `concepts`. No changes to project files. Leave both cards open.",
    ),
  );
  const updatedConcepts = card(updated, "concepts");
  assert.equal(updatedConcepts.id, concepts.id);
  assert.deepEqual(card(updated, "titles"), titles);
  assert.notDeepEqual(updatedConcepts.interactive.messages, concepts.interactive.messages);
  const commandResults = updated.messages
    .slice(afterRestart.messages.length)
    .filter((entry) => "kind" in entry && entry.kind === "tool");
  assert(
    commandResults.some(
      ({ result }) => result?.isError && /AcceptanceUnknownComponent|неизвестн/i.test(result.text),
    ),
  );
  return {
    chat,
    folder,
    otherChat,
    otherFolder: duplicate.folder,
    titles,
    updated,
    originalSnapshots,
  };
}

async function restoreStyle() {
  const folder = join(root, "style");
  const chat = await open(folder);
  const updated = await request(chat);
  const published = (await Bun.file(join(root, "style-published.json")).json()) as ChatState;
  const titles = card(published, "titles");
  assert.deepEqual(titles, card(updated, "titles"));
  assert.notDeepEqual(card(published, "concepts"), card(updated, "concepts"));
  const { variants } = await request<{ variants: { name: string; folder: string }[] }>(
    chat.replace(/\/chat\/codex$/, "/variants"),
  );
  const otherFolder = variants.find(({ name }) => name === "Control variant")?.folder;
  assert(otherFolder);
  return {
    chat,
    folder,
    otherChat: await open(otherFolder),
    otherFolder,
    titles,
    updated,
    originalSnapshots: await snapshots(chat, titles),
  };
}

function styleValues(entry: Card, choice: string, comment: string) {
  const nodes = surfaceComponents(entry.interactive.messages);
  return {
    choice,
    comment,
    ...(nodes.some(({ component }) => component === "ColorPicker") && { color: "#5949AD" }),
    ...(nodes.some(({ component }) => component === "AssetPicker") && { asset: "" }),
  };
}

async function runStyle() {
  const { chat, folder, otherChat, otherFolder, titles, updated, originalSnapshots } = resume
    ? await restoreStyle()
    : await prepareStyle();
  const design = Bun.file(join(folder, "design.md"));
  const initialDesign = await design.text();
  const updatedConcepts = card(updated, "concepts");
  const values = styleValues(titles, "poster", "Keep the larger title.");
  const stale = await request<{ message: string }>(
    `${chat}/interactive`,
    {
      messageId: updatedConcepts.id,
      action: "submit",
      values: styleValues(updatedConcepts, "poster", "Draft stays"),
    },
    422,
  );
  assert.match(stale.message, /актуальный вариант/);
  const outdated = await request<{ message: string }>(
    `${chat}/interactive`,
    {
      messageId: titles.id,
      action: "apply_style",
      values,
      shownText: "An outdated confirmation",
    },
    422,
  );
  assert.match(outdated.message, /Поручение изменилось/);
  assert.equal(await design.text(), initialDesign);

  const nodes = surfaceComponents(titles.interactive.messages);
  const group = nodes.find(({ component }) => component === "RadioGroup");
  const label = (group?.options as { label: string; value: string }[] | undefined)?.find(
    ({ value }) => value === values.choice,
  )?.label;
  const styles = nodes.find(({ component }) => component === "ApplyStyle")?.styles as
    Record<string, string> | undefined;
  const style = styles?.[values.choice];
  assert(label && style);
  const shownText = styleDocument(label, style, values);
  const answered = await capture(
    "style-answered",
    await answer(chat, titles, "apply_style", values, shownText),
  );
  assert.equal(answered.messages.length, updated.messages.length);
  assert.equal(card(answered, "titles").interactive.responseAction, "apply_style");
  assert.deepEqual(card(answered, "titles").interactive.session, titles.interactive.session);
  assert.deepEqual(await snapshots(chat, card(answered, "titles")), originalSnapshots);
  const applied = await design.text();
  assert.equal(applied, shownText);
  assert.equal((await request(otherChat)).messages.length, 0);
  const otherDesign = Bun.file(join(otherFolder, "design.md"));
  assert.equal((await otherDesign.exists()) ? await otherDesign.text() : undefined, initialDesign);
  await request(
    `${chat}/interactive`,
    { messageId: titles.id, action: "apply_style", values },
    422,
  );
  assert.equal(await design.text(), applied);
  assert.deepEqual((await request(chat)).messages, answered.messages);
  console.log(
    "PASS style",
    JSON.stringify({
      values,
      effect: "design.md in source variant",
      snapshots: Object.keys(originalSnapshots).length,
    }),
  );

  await request(`${chat}/send`, {
    model,
    reasoningEffort: "low",
    text:
      "Run one PowerShell shell command `Start-Sleep -Seconds 25`. During this turn an A2UI confirmation may arrive. " +
      "As soon as the command ends, respond with STEER-END and the confirmed choice and exact comment if present. No project edits.",
  });
  const busy = await wait(
    "Codex sleep command is active",
    async () => {
      const running = await request(chat);
      return running.running &&
        running.messages
          .slice(answered.messages.length)
          .some(
            (entry) =>
              "kind" in entry &&
              entry.kind === "tool" &&
              entry.status === "running" &&
              JSON.stringify(entry.input).includes("Start-Sleep"),
          )
        ? running
        : undefined;
    },
    50_000,
  );
  const activeAuthor = busy.messages
    .slice(answered.messages.length)
    .find((entry) => "role" in entry && entry.role === "author");
  assert(activeAuthor && "role" in activeAuthor && activeAuthor.turn);
  await request(`${chat}/interactive`, {
    messageId: updatedConcepts.id,
    action: "submit",
    values: styleValues(updatedConcepts, "editorial", "STEER-FROM-CARD"),
  });
  const steered = await capture("style-steered", await idle(chat));
  const partial = steered.messages.slice(answered.messages.length);
  assert(
    partial.some(
      (entry) =>
        "role" in entry &&
        entry.role === "agent" &&
        entry.turn === activeAuthor.turn &&
        entry.text.includes("STEER-END") &&
        entry.text.includes("editorial") &&
        entry.text.includes("STEER-FROM-CARD"),
    ),
  );
  assert.equal(partial.filter((entry) => "kind" in entry && entry.kind === "result").length, 1);
  console.log(
    "PASS steer",
    "STEER-END, editorial, and STEER-FROM-CARD in the active turn; one completion",
  );
}

try {
  await saveVoiceSamples(state);
  await start();
  for (const scenario of [animation, voice, review, storyboard]) {
    if (Bun.argv.length > 2 && !Bun.argv.slice(2).includes(scenario.example)) continue;
    try {
      await runScenario(scenario);
    } catch (error) {
      console.error("FAIL", scenario.example, error);
      process.exitCode = 1;
    }
  }
  if ((!resume && Bun.argv.length === 2) || Bun.argv.slice(2).includes("style")) {
    try {
      await runStyle();
    } catch (error) {
      console.error("FAIL", "style", error);
      process.exitCode = 1;
    }
  }
} finally {
  await stop();
}
