import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Browser, ElementHandle, HTTPRequest, Page } from "puppeteer-core";
import { api } from "../../apps/server/src/api";
import { previewFrameUrl } from "../../apps/studio/src/features/editor/preview-frame";
import { projectTemplateComposition } from "../../apps/server/src/features/projects/project-templates";
import type { ChatState } from "../../packages/workerdeck/src/chat";

const loader = '[data-studio-loading="true"]';
const preview = 'section[aria-label="Предпросмотр композиции"]';
const play = `${preview} button[aria-label="Воспроизвести"]`;
const sidebar = '[aria-label="Проекты и материалы"]';
const sidePanel = '[data-studio-overlay="sidebar"][data-open]';
const backdrop = ".studio-overlay-backdrop";
const transcript = '[data-slot="conversation-content"]';
const fullscreenTable = '[data-streamdown="table-fullscreen"]';
const variantTrigger = 'button[aria-pressed="true"] + button[aria-label^="Действия с вариантом "]';
const sampleVariant = "Короткая версия";
const sampleCopy = "Короткая версия — копия";
const renamedCopy = "Версия для публикации";
const manualProjectFolder = 'button[aria-controls="manual-project-path"]';
const chatImageFixture = "fa000000-0000-4000-8000-000000000001.png";
const fixturePng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLuoAAAAASUVORK5CYII=",
  "base64",
);
const idleChat: ChatState & { available: boolean } = {
  available: true,
  running: false,
  messages: [],
};

function holdRequest() {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { wait: promise, release: resolve };
}

type FixtureGates = {
  open: Promise<void>;
  preview: Promise<void>;
  disconnectOnce?: boolean;
  afterRefresh?: (project: { previewUrl: string }) => Promise<void>;
};

async function fixtureResponse(
  request: HTTPRequest,
  path: string,
  folder: string,
  chat: ChatState,
  gates?: FixtureGates,
): Promise<Response> {
  if (
    request.method() === "GET" &&
    (path === "/motion" ||
      path === "/projects/templates" ||
      path.startsWith("/projects/templates/"))
  ) {
    return api.request(path + new URL(request.url()).search);
  }
  if (path === "/projects/open" && request.method() === "POST") {
    const body = await request.fetchPostData();
    const requested = JSON.parse(body ?? "{}").folder;
    assert.ok(
      typeof requested === "string" &&
        (requested === folder || dirname(requested) === join(folder, ".bestgen", "variants")),
      "Only the isolated fixture can be opened",
    );
    await gates?.open;
    const response = await api.request(path, {
      method: "POST",
      body,
      headers: { "Content-Type": "application/json" },
    });
    if (gates?.afterRefresh) assert.equal(JSON.parse(body ?? "{}").refreshOnly, true);
    if (response.ok && gates?.afterRefresh && JSON.parse(body ?? "{}").refreshOnly)
      await gates.afterRefresh(await response.clone().json());
    return response;
  }
  if (path.endsWith("/variants") && /^(GET|POST)$/.test(request.method())) {
    return api.request(path, {
      method: request.method(),
      body: request.method() === "POST" ? await request.fetchPostData() : undefined,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (path.endsWith("/variant") && /^(PATCH|DELETE)$/.test(request.method())) {
    return api.request(path, {
      method: request.method(),
      body: request.method() === "PATCH" ? await request.fetchPostData() : undefined,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (request.method() === "GET" && path.endsWith("/chat/codex")) {
    const etag = '"fixture-chat"';
    if (request.headers()["if-none-match"] === etag)
      return new Response(null, { status: 304, headers: { ETag: etag } });
    return Response.json(chat, { headers: { ETag: etag } });
  }
  if (request.method() === "GET" && path.endsWith("/chat/codex/options")) {
    if (chat.contextUsage) {
      return Response.json({
        models: [
          { value: "fixture-model", displayName: "Тестовая модель" },
          { value: "fixture-alternative", displayName: "Вторая тестовая модель" },
        ],
        model: "fixture-model",
        accepts: ["image/png"],
        reasoningEfforts: [],
        skills: [],
      });
    }
    return Response.json({ models: [], accepts: [], reasoningEfforts: [], skills: [] });
  }
  if (request.method() === "GET" && path.endsWith(`/chat/codex/images/${chatImageFixture}`)) {
    return new Response(fixturePng, { headers: { "Content-Type": "image/png" } });
  }
  if (request.method() === "POST" && path.endsWith("/explorer")) {
    return Response.json({ opened: true });
  }
  if (request.method() === "POST" && path.endsWith("/images")) {
    const form = new FormData();
    form.set("file", new File([fixturePng], "dropped.png", { type: "image/png" }));
    return api.request(path, {
      method: "POST",
      headers: { Origin: process.env.BESTGEN_STUDIO_ORIGIN ?? "http://127.0.0.1:3030" },
      body: form,
    });
  }
  if (path === "/narration/settings/storage")
    return Response.json({ samplesBytes: 0, intermediateBytes: 0 });
  if (request.method() === "GET" && path.endsWith("/narration/fragments"))
    return Response.json({ fragments: [] });
  if (request.method() === "GET" && path.endsWith("/narration/jobs"))
    return Response.json({ jobs: [] });
  if (request.method() === "GET" && path.endsWith("/narration/pending"))
    return Response.json({ pending: null, canTranscribe: false });
  if (
    /^\/projects\/[a-f0-9]{64}\/narration\/settings$/.test(path) &&
    /^(GET|PUT)$/.test(request.method())
  ) {
    const body = request.method() === "PUT" ? await request.fetchPostData() : undefined;
    if (body) assert.doesNotMatch(body, /apiKey|token|hasKey/i);
    return api.request(path, {
      method: request.method(),
      headers: {
        "Content-Type": "application/json",
        Origin: process.env.BESTGEN_STUDIO_ORIGIN ?? "http://127.0.0.1:3030",
      },
      body,
    });
  }
  const refreshCatalog = request.method() === "POST" && path === "/narration/settings/catalog";
  if ((request.method() === "GET" && path === "/narration/settings") || refreshCatalog) {
    if (refreshCatalog)
      assert.deepEqual(JSON.parse((await request.fetchPostData()) ?? "{}"), {
        provider: "routerai",
      });
    const model = (id: string, voices: string[]) => ({
      id,
      label: id,
      source: "built-in",
      voices: voices.map((voice) => ({ id: voice, label: voice })),
      capabilities: { instructions: false, dialogue: false, transcription: true },
    });
    return Response.json({
      provider: "routerai",
      providers: {
        gemini: {
          label: "Google Gemini",
          keySource: "none",
          hasKey: false,
          model: "gemini-3.8-flash-tts",
          voice: "Kore",
          defaultModel: "gemini-3.8-flash-tts",
          catalogStatus: "built-in",
          models: [
            {
              ...model("gemini-3.8-flash-tts", ["Kore"]),
              capabilities: { instructions: true, audioTags: true },
            },
          ],
        },
        routerai: {
          label: "RouterAI",
          keySource: "local",
          hasKey: true,
          model: "legacy/model",
          voice: "old-voice",
          defaultModel: "x-ai/grok-voice-tts-1.0",
          replacementModel: "x-ai/grok-voice-tts-1.0",
          catalogStatus: refreshCatalog ? "available" : "built-in",
          models: [
            model("x-ai/grok-voice-tts-1.0", ["eve", "ara", "rex", "sal", "leo"]),
            ...(refreshCatalog
              ? [
                  {
                    ...model("qwen/qwen-audio-3.1-tts-flash", [
                      "qwen-audio-3.1-tts-flash-veter_ru",
                    ]),
                    source: "api",
                  },
                ]
              : []),
          ],
        },
        polza: {
          label: "PolzaAI",
          model: "openai/gpt-4o-mini-tts",
          voice: "missing",
          hasKey: false,
          keySource: "none",
          defaultModel: "openai/gpt-4o-mini-tts",
          replacementVoice: "alloy",
          catalogStatus: "built-in",
          models: [model("openai/gpt-4o-mini-tts", ["alloy", "ash"])],
        },
      },
    });
  }
  if (request.method() === "POST" && path === "/narration/settings/sample") {
    const body = JSON.parse((await request.fetchPostData()) ?? "{}");
    assert.deepEqual(body, {
      provider: "routerai",
      model: "qwen/qwen-audio-3.1-tts-flash",
      voice: "qwen-audio-3.1-tts-flash-veter_ru",
      text: "Сегодня мы отправимся в путешествие и узнаем, как рождается звук.",
    });
    return Response.json({
      status: "ready",
      cached: true,
      audioMime: "audio/mpeg",
      model: body.model,
      voice: body.voice,
      audioBase64: Buffer.from(silentMp3(80)).toString("base64"),
    });
  }
  if (
    request.method() === "POST" &&
    path.startsWith("/preview/") &&
    path.endsWith("/player-ready")
  ) {
    return api.request(path, {
      method: "POST",
      body: await request.fetchPostData(),
      headers: {
        "Content-Type": "application/json",
        Origin: process.env.BESTGEN_STUDIO_ORIGIN ?? "http://127.0.0.1:3030",
      },
    });
  }
  if (request.method() === "PUT" && path.includes("/brief/")) {
    return api.request(path, {
      method: "PUT",
      body: await request.fetchPostData(),
      headers: { "Content-Type": "application/json" },
    });
  }
  if (request.method() === "PUT" && path.endsWith("/timeline")) {
    return api.request(path, {
      method: "PUT",
      body: await request.fetchPostData(),
      headers: { "Content-Type": "application/json" },
    });
  }
  if (request.method() === "PATCH" && path.endsWith("/canvas")) {
    return api.request(path, {
      method: "PATCH",
      body: await request.fetchPostData(),
      headers: { "Content-Type": "application/json" },
    });
  }
  if (request.method() === "POST" && path.endsWith("/chat/codex/send")) {
    return Response.json(chat, { status: 202 });
  }
  if (
    request.method() === "GET" &&
    (path.startsWith("/preview/") || path.includes("/timeline/") || path.includes("/brief/"))
  ) {
    if (path.startsWith("/preview/") && path.endsWith("/index.html")) await gates?.preview;
    return api.request(path + new URL(request.url()).search);
  }
  throw new Error(`Unexpected fixture request: ${request.method()} ${path}`);
}

async function agentScript(entry: string) {
  const studio = join(import.meta.dir, "../../apps/studio");
  const bundle = await Bun.build({
    entrypoints: [join(studio, "test", entry)],
    tsconfig: join(studio, "tsconfig.json"),
    target: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  if (!bundle.success) throw new AggregateError(bundle.logs);
  const [script] = bundle.outputs;
  assert.ok(script);
  return script.text();
}

export async function checkFragments(browser: Browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  try {
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (request.url().endsWith("/assets/active.wav"))
        void request.respond({ contentType: "audio/mpeg", body: Buffer.from(silentMp3(300)) });
      else if (request.url().endsWith("/fragments/1/takes/b/audio"))
        void request.respond({ contentType: "audio/mpeg", body: Buffer.from(silentMp3(115)) });
      else void request.abort();
    });
    await page.setContent(
      '<base href="http://127.0.0.1/"><body data-controls="true" data-fragments="yes"><div id="app"></div></body>',
    );
    await page.addScriptTag({ content: await agentScript("narration-agent.tsx"), type: "module" });
    await page.waitForSelector("text/Используем готовое распознавание");
    const press = (label: string) =>
      page.evaluate((name) => Reflect.get(window, "actOnNarration")(name), label);
    assert.deepEqual(await press("Проверить текст"), { ok: true, requests: [{ mode: "words" }] });
    await page.waitForSelector("text/Возможные расхождения");
    await page.waitForSelector("text/Пропуск · Начало");
    await page.waitForSelector("text/Число · 10 → 20");
    await page.waitForSelector("text/Повтор · Конец");
    await press("Слушать с 2.10 с");
    const source = 'audio[src$="/assets/active.wav"]';
    await page.waitForFunction(() => {
      const audio = document.querySelector<HTMLAudioElement>('audio[src$="/assets/active.wav"]');
      return audio && !audio.paused && audio.currentTime >= 2.1 && audio.currentTime < 3;
    });
    await page.$eval(source, (el) => (el as HTMLAudioElement).pause());
    assert.deepEqual((await press("Переозвучить в 2.10 с")).requests, [{ mode: "words" }]);
    await page.waitForSelector('article[aria-label="Фрагмент 2"] ::-p-text(Записать дубль)');
    assert.equal((await press("Записать дубль")).ok, false);
    await press("Отмена");
    await page.locator("text/Текст").click();
    await page
      .locator('textarea[aria-label="Текст диктора"]')
      .fill("Начало.\n\nТеперь иначе.\n\nКонец.");
    await page.locator("text/Сохранить").click();
    await page.waitForSelector("text/Сохранено в папке проекта");
    assert.equal(await page.$("text/Возможные расхождения"), null);
    await page.locator("text/Фрагменты").click();
    await page.waitForSelector("text/Теперь иначе.");
    assert.deepEqual(
      await page.$$eval("article > header", (nodes) =>
        nodes.map((node) => node.textContent?.includes("Изменён")),
      ),
      [false, true, false],
    );
    const active = () =>
      page.$$eval("article header", (nodes) => nodes.map((node) => node.innerText));
    const [first, , last] = await active();
    await page.locator("text/Подготовка озвучки").click();
    assert.ok((await press("Озвучить изменения")).ok);
    await page.waitForSelector("text/Готово 2 из 3 · новых 1");
    assert.equal((await press("Запустить озвучку")).ok, false);
    await page.evaluate(() => {
      document.body.dataset.approved = "yes";
    });
    await press("Запустить озвучку");
    await page.waitForSelector("text/Дорожка · 7.0 с");
    const updated = await active();
    assert.equal(updated[0], first);
    assert.match(updated[1]!, /Дубль 2/);
    assert.match(last!, /4.00 – 6.00 с/);
    assert.match(updated[2]!, /5.00 – 7.00 с/);
    assert.match(updated[2]!, /Дубль 1/);
    await page.locator("text/Дубли (2)").click();
    await page.waitForSelector("text/Середина.");
    const playback = 'audio[src$="/takes/b/audio"]';
    await page.$eval(playback, (audio) => (audio as HTMLAudioElement).play());
    await page.waitForFunction(
      (selector) => (document.querySelector<HTMLAudioElement>(selector)?.currentTime ?? 0) > 0,
      {},
      playback,
    );
    await page.$eval(playback, (audio) => (audio as HTMLAudioElement).pause());
    assert.ok((await press("Новый дубль фрагмента 2")).ok);
    assert.deepEqual((await press("Записать дубль")).requests.at(-1), { mode: "new" });
    await page.waitForSelector("text/Дубль 3");
    assert.deepEqual((await press("Собрать дорожку")).requests.at(-1), { assembly: { speed: 1 } });
    await page.waitForSelector("text/Дорожка · 8.0 с");
    assert.match((await active())[2]!, /6.00 – 8.00 с/);
    assert.deepEqual((await press("Выбрать дубль 2 фрагмента 2")).requests.at(-1), { take: "b" });
    await page.waitForSelector("text/Выбран дубль 2");

    await press("Собрать дорожку");
    await page.waitForSelector("text/Сборка не удалась");
    assert.ok(await page.$('audio[src$="/jobs/long/audio"]'));
    process.stdout.write("PASS Narration fragments, takes and local assembly\n");
  } finally {
    await page.close();
  }
}

export async function checkNarrationKey(browser: Browser) {
  const content = await agentScript("narration-agent.tsx");
  const page = await browser.newPage();
  try {
    await page.setContent('<div id="app"></div>');
    await page.addScriptTag({ content, type: "module" });
    await page.waitForSelector('input[type="password"]');
    const press = (label: string) =>
      page.evaluate((name) => Reflect.get(window, "actOnNarration")(name), label);
    assert.deepEqual(await press("Удалить ключ"), { ok: true, requests: [] });
    assert.deepEqual(await press("Подтвердить удаление"), { ok: false, requests: [] });
    await page.evaluate(() => {
      document.body.dataset.approved = "yes";
    });
    assert.deepEqual(await press("Подтвердить удаление"), {
      ok: true,
      requests: [
        { provider: "polza", model: "custom/model", voice: "custom-voice", removeKey: true },
      ],
    });
    await page.waitForSelector("text/Ключ из окружения");
    assert.equal(await page.$("text/Удалить ключ"), null);
    process.stdout.write(
      "PASS Narration key removal needs approval and reveals environment fallback\n",
    );
  } finally {
    await page.close();
  }
}

export async function checkGemini(browser: Browser) {
  const catalog = await browser.newPage();
  catalog.setDefaultTimeout(12000);
  try {
    await catalog.setContent(
      `<body data-provider="gemini" data-sample="${Buffer.from(silentMp3(80)).toString("base64")}"><div id="app"></div></body>`,
    );
    await catalog.addScriptTag({
      content: await agentScript("narration-agent.tsx"),
      type: "module",
    });
    const act = (label: string, value?: string) =>
      catalog.evaluate((name, v) => Reflect.get(window, "actOnNarration")(name, v), label, value);
    await catalog.waitForSelector('input[type="password"]');
    await catalog.locator("text/Сравнить голоса").click();
    assert.ok((await act("Поиск голоса", "лёгкий")).ok);
    await catalog.waitForSelector('[aria-label="Послушать Kore"]', { hidden: true });
    assert.ok((await act("Текст образца", "Мой пример")).ok);
    assert.ok((await act("Инструкция диктору", "Мягко")).ok);
    const sample = {
      provider: "gemini",
      model: "gemini-3.8-flash-tts",
      voice: "Aoede",
      instructions: "Мягко",
      text: "Мой пример",
    };
    assert.deepEqual(await act("Послушать Aoede"), { ok: true, requests: [sample] });
    await catalog.waitForSelector("text/расходует квоту");
    assert.deepEqual(await act("Создать образец"), { ok: false, requests: [sample] });
    await catalog.evaluate(() => {
      document.body.dataset.approved = "yes";
    });
    const approved = { ...sample, allowSynthesis: true };
    assert.deepEqual(await act("Создать образец"), { ok: true, requests: [sample, approved] });
    await catalog.waitForFunction(() => (document.querySelector("audio")?.currentTime ?? 0) > 0);
    assert.ok((await act("Поиск голоса", "")).ok);
    await catalog.locator('[aria-label="Послушать Kore"]').click();
    await catalog.locator("text/Создать образец").click();
    await catalog.waitForSelector("text/Образец Kore");
    assert.deepEqual((await act("Послушать Aoede")).requests, [
      sample,
      approved,
      { ...sample, voice: "Kore" },
      { ...approved, voice: "Kore" },
      sample,
    ]);
    await catalog.waitForSelector("text/Из кеша");
    assert.equal(
      await catalog.$eval(
        'input[placeholder="Выберите или введите голос"]',
        (el) => (el as HTMLInputElement).value,
      ),
      "Kore",
    );

    await catalog.goto("about:blank");
    await catalog.setContent(
      '<body data-controls="true" data-recording="yes"><div id="app"></div></body>',
    );
    await catalog.addScriptTag({
      content: await agentScript("narration-agent.tsx"),
      type: "module",
    });
    await catalog.waitForSelector("text/Переозвучить текст");
    await catalog.waitForSelector("text/Запись · Puck · 2.50 с");
    await catalog.waitForSelector("text/Новый голос · Kore");
    await catalog.locator("text/Голос диктора").click();
    assert.deepEqual(await act("Настроить для варианта"), {
      ok: true,
      requests: [{ mode: "custom" }],
    });
    await catalog.waitForSelector("text/Инструкция диктору");
    assert.equal(await catalog.$('input[type="password"]'), null);
    assert.deepEqual(await act("Вернуть настройки студии"), {
      ok: true,
      requests: [{ mode: "custom" }, { mode: "inherit" }],
    });
    await catalog.waitForSelector("text/Настроить для варианта");
  } finally {
    await catalog.close();
  }

  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  const content = await agentScript("narration-agent.tsx");
  try {
    await page.setContent('<body data-provider="gemini"><div id="app"></div></body>');
    await page.addScriptTag({ content, type: "module" });
    await page.waitForSelector('input[type="password"]');
    assert.ok(await page.$('a[href="https://aistudio.google.com/apikey"]'));
    const model = 'input[placeholder="По умолчанию"]';
    await page.click('button[aria-label="Показать подсказки моделей"]');
    await page.waitForSelector("text/Gemini 3.8 Flash-Lite TTS");
    await page.click("text/Gemini 3.8 Flash-Lite TTS");
    assert.equal(
      await page.$eval(model, (input) => (input as HTMLInputElement).value),
      "gemini-3.8-flash-lite-tts",
    );
    await page.click('button[aria-label="Показать подсказки голосов"]');
    await page.waitForSelector("text/Puck");
    await page.click("text/Puck");
    assert.ok(
      (
        await page.evaluate(() =>
          Reflect.get(window, "actOnNarration")("Инструкция диктору", "Читайте спокойно."),
        )
      ).ok,
    );
    const press = (label: string) =>
      page.evaluate((name) => Reflect.get(window, "actOnNarration")(name), label);
    const values = {
      provider: "gemini",
      model: "gemini-3.8-flash-lite-tts",
      voice: "Puck",
      instructions: "Читайте спокойно.",
    };
    assert.deepEqual(await press("Проверить подключение"), { ok: true, requests: [values] });
    await page.waitForSelector("text/Синтез речи не проверялся");
    assert.equal(await page.$("audio"), null);
    assert.deepEqual(await press("Сохранить настройки"), { ok: true, requests: [values, values] });
    await page.waitForSelector("text/Образцы голосов · 2 МиБ");
    assert.equal((await press("Очистить временные файлы")).ok, false);
    await page.evaluate(() => {
      document.body.dataset.approved = "yes";
    });
    assert.equal((await press("Очистить временные файлы")).ok, true);
    await page.waitForSelector("text/Образцы голосов · 0 Б");
    await page.waitForSelector("text/Промежуточные записи · 5 МиБ");
    await page.goto("about:blank");
    await page.setContent('<body data-controls="true"><div id="app"></div></body>');
    await page.addScriptTag({ content, type: "module" });
    await page.waitForSelector("text/Озвучить текст");
    const posted = (operation: string) => ({
      url: "/api/bestgen/projects/variant/narration/" + operation,
      method: "POST",
    });
    assert.deepEqual(await press("Озвучить текст"), { ok: true, requests: [posted("jobs/plan")] });
    await page.waitForSelector("text/1200 знаков");
    await page.waitForSelector("text/Готово 1 из 3 · новых 2");
    assert.equal((await press("Запустить озвучку")).ok, false);
    await page.evaluate(() => {
      document.body.dataset.approved = "yes";
    });
    assert.deepEqual(await press("Запустить озвучку"), {
      ok: true,
      requests: [posted("jobs/plan"), posted("jobs")],
    });
    await page.waitForSelector("text/Синхронизация не завершена.");
    await page.waitForSelector("text/Не удалось получить метки.");
    assert.ok(await page.$('audio[src$="assets/pending.wav"]'));
    assert.deepEqual(await press("Повторить синхронизацию"), {
      ok: true,
      requests: [posted("jobs/plan"), posted("jobs"), posted("retry-timing")],
    });
    await page.waitForSelector('body[data-updated="variant"]');
    await page.waitForSelector('audio[src$="assets/pending.wav"]', { hidden: true });
    await page.evaluate(() => {
      delete document.body.dataset.approved;
    });
    assert.ok((await press("Проверить текст")).ok);
    await page.waitForSelector("text/Распознавание может быть платным");
    assert.equal((await press("Распознать и проверить")).ok, false);
    assert.equal((await press("Отмена")).requests.length, 3);
    await page.waitForSelector("text/Распознать и проверить", { hidden: true });
    await press("Проверить текст");
    await page.evaluate(() => {
      document.body.dataset.approved = "yes";
    });
    assert.deepEqual((await press("Распознать и проверить")).requests.slice(3), [
      { mode: "words", allowRecognition: true },
    ]);
    await page.waitForSelector("text/Расхождений не найдено");
    assert.deepEqual((await press("Проверить текст")).requests.at(-1), { mode: "words" });
    await page.locator("text/Распознанный текст и границы слов").click();
    await page.waitForSelector("text/Привет!");
    await page.waitForSelector("text/0.14 – 1.75 с");
    await page.goto("about:blank");
    await page.setContent(
      '<body data-controls="true" data-job="uncertain"><div id="app"></div></body>',
    );
    await page.addScriptTag({ content, type: "module" });
    await page.waitForSelector("text/Возможно повторное списание");
    assert.ok(await page.$('audio[src*="/jobs/first/audio"]'));
    assert.equal((await press("Повторить с риском списания")).ok, false);
    await page.evaluate(() => {
      document.body.dataset.approved = "yes";
    });
    assert.deepEqual((await press("Повторить с риском списания")).requests, [
      { allowUncertain: true },
    ]);
    await page.waitForSelector('[role="progressbar"]');
    await page.waitForSelector("text/Готово 1 из 3");
    await press("Остановить озвучку");
    await page.waitForSelector("text/Озвучка остановлена");
    assert.deepEqual((await press("Продолжить")).requests.at(-1), { allowUncertain: false });
    await page.evaluate(() => {
      document.body.dataset.job = "stale";
    });
    await page.waitForSelector("text/Озвучить изменения");
    await press("Применить запись");
    await page.waitForSelector('body[data-updated="variant"]');
    await page.click("summary");
    await press("Удалить сборку");
    await page.waitForSelector("text/Подтвердить удаление сборки");
    await press("Оставить");
    assert.ok(await page.$("summary"));
    await press("Удалить сборку");
    await page.waitForSelector("text/Подтвердить удаление сборки");
    await press("Подтвердить удаление сборки");
    await page.waitForSelector("summary", { hidden: true });
    await page.goto("about:blank");
    await page.setContent(
      '<body data-controls="true" data-start="yes" data-approved="yes"><div id="app"></div></body>',
    );
    await page.addScriptTag({ content, type: "module" });
    await page.waitForSelector("text/Озвучить текст");
    await press("Озвучить текст");
    await page.waitForSelector("text/Запустить озвучку");
    await press("Запустить озвучку");
    await page.waitForSelector('[role="progressbar"][data-indeterminate]');
    await page.evaluate(() => Reflect.get(window, "openOtherProject")());
    await page.waitForSelector("text/Второй проект");
    await page.evaluate(() => {
      document.body.dataset.job = "completed";
    });
    await page.waitForSelector("text/Озвучка готова");
    assert.equal(await page.$("body[data-updated]"), null);
    await page.goto("about:blank");
    await page.setContent(
      '<body data-controls="true" data-kind="clip" data-job="uncertain"><div id="app"></div></body>',
    );
    await page.addScriptTag({ content, type: "module" });
    await page.waitForSelector("text/Возможно повторное списание");
    assert.ok(await page.$("text/Реплика из чата"));
    assert.equal((await press("Повторить с риском списания")).ok, false);
    await page.evaluate(() => {
      document.body.dataset.approved = "yes";
    });
    assert.deepEqual((await press("Повторить с риском списания")).requests, [
      { allowUncertain: true },
    ]);
    await page.evaluate(() => {
      document.body.dataset.job = "completed";
    });
    await page.waitForSelector("summary");
    assert.match(await page.$eval("summary", (node) => node.textContent), /Реплика из чата/);
    await page.click("summary");
    await page.waitForSelector("text/Попросите агента");
    assert.equal(await page.$("text/Применить запись"), null);
    assert.equal(await page.$("body[data-updated]"), null);
    process.stdout.write(
      "PASS Narration recovery, consent, cancellation, progress and stale recording\n",
    );
    process.stdout.write(
      "PASS Gemini checks API access, recovers saved WAV and transcribes only on request\n",
    );
  } finally {
    await page.close();
  }
}

async function checkUpdateConfirmation(browser: Browser) {
  const content = await agentScript("desktop-update-agent.tsx");
  for (const component of ["button", "toast"]) {
    const page = await browser.newPage();
    try {
      await page.setContent('<div id="app"></div>');
      await page.addScriptTag({ content, type: "module" });
      await page.waitForSelector('[data-slot="toast-action"]');
      await page.click('[data-slot="toast-action"]');
      await page.waitForSelector('[data-slot="toast"][data-agent-confirm]');
      const press = () =>
        page.evaluate((kind) => Reflect.get(window, "pressRestart")(kind), component);
      assert.deepEqual(await press(), { ok: false, commands: ["prepare_update"] });
      await page.evaluate(() => {
        document.body.dataset.approved = "yes";
      });
      assert.deepEqual(await press(), { ok: true, commands: ["prepare_update", "install_update"] });
      process.stdout.write(`PASS Desktop restart requires agent approval via ${component}\n`);
    } finally {
      await page.close();
    }
  }
}

async function confirmTemplate(page: Page) {
  const useTemplate = await page.waitForFunction(() =>
    Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Использовать шаблон" && !button.disabled,
    ),
  );
  const confirm = useTemplate.asElement();
  assert.ok(confirm);
  await (await confirm.toElement("button")).click();
}

export async function checkAssembly(browser: Browser) {
  const page = await browser.newPage();
  const content = await agentScript("narration-agent.tsx");
  page.setDefaultTimeout(4000);
  const act = (label: string, value?: string) =>
    page.evaluate((name, v) => Reflect.get(window, "actOnNarration")(name, v), label, value);
  async function open(attributes: string) {
    await page.goto("about:blank");
    await page.setContent("<body " + attributes + '><div id="app"></div></body>');
    await page.addScriptTag({ content, type: "module" });
  }
  try {
    for (const variant of [false, true]) {
      await open(variant ? 'data-controls="true"' : "");
      await page.waitForSelector("text/Словарь произношения");
      await act("Словарь произношения");
      await page.waitForSelector("text/Добавить слово");
      await act("Добавить слово");
      await act("Написание 1", "Kubernetes");
      await act("Произношение 1", "Кубернетес");
      const url =
        "/api/bestgen" + (variant ? "/projects/variant" : "") + "/narration/settings/pronunciation";
      assert.deepEqual((await act("Сохранить словарь")).requests, [
        { url, body: { entries: [{ word: "Kubernetes", pronunciation: "Кубернетес" }] } },
      ]);
      await page.waitForSelector("text/Словарь сохранён");
      await act("Удалить слово 1");
      assert.deepEqual((await act("Сохранить словарь")).requests.at(-1), {
        url,
        body: { entries: [] },
      });
    }
    await open('data-controls="true" data-local="yes"');
    await page.waitForSelector("text/Озвучить текст");
    await act("Скорость речи, ×", "1.25");
    await act("Хронометраж, с", "60");
    const options = { force: false, speed: 1.25, duration: 60 };
    assert.deepEqual((await act("Озвучить текст")).requests, [options]);
    await page.waitForSelector("text/Запустить озвучку");
    await act("Скорость речи, ×", "1.6");
    await page.waitForSelector("text/Запустить озвучку", { hidden: true });
    await page.waitForSelector("text/Введите скорость");
    await act("Скорость речи, ×", "1.25");
    await act("Озвучить текст");
    await page.waitForSelector("text/Запустить озвучку");
    assert.deepEqual((await act("Запустить озвучку")).requests.at(-1), {
      ...options,
      fingerprint: "local",
    });
    for (const fit of [true, false]) {
      const issue = fit ? "fit" : "pause";
      await open('data-controls="true" data-job="failed" data-issue="' + issue + '"');
      await page.waitForSelector("text/" + (fit ? "1,583×" : "Распознавание может быть платным"));
      const approve = fit ? "Ускорить эту сборку" : "Распознать для паузы";
      if (fit) {
        await act("Изменить хронометраж");
        assert.equal(
          await page.evaluate(() => document.activeElement?.getAttribute("placeholder")),
          "По записи",
        );
        await act("Сократить с агентом");
        await page.waitForSelector("text/Сократи текст диктора до 60 с");
        await act("Редактировать текст");
        await page.waitForSelector("body[data-editing]");
      }
      assert.deepEqual(await act(approve), { ok: false, requests: [] });
      assert.deepEqual(await act("Оставить запись"), { ok: true, requests: [] });
      assert.ok(await page.$('audio[src*="/jobs/first/audio"]'));
      assert.equal(await page.$("text/" + approve), null);
      await act("Показать варианты");
      await page.evaluate(() => {
        document.body.dataset.approved = "yes";
      });
      assert.deepEqual((await act(approve)).requests, [
        fit ? { approvedSpeed: 95 / 60 } : { allowPauseRecognition: true },
      ]);
      assert.ok(await page.$('input[min="0.75"][max="1.5"]'));
    }
    await open('data-controls="true" data-job="failed" data-issue="timing"');
    await page.waitForSelector("text/Событие «title» · фраза «Цены растут»");
    await page.waitForSelector("text/Распознавание может быть платным");
    assert.equal(await page.$("text/Повторить синхронизацию"), null);
    const sync = "Распознать и синхронизировать";
    assert.deepEqual(await act(sync), { ok: false, requests: [] });
    assert.deepEqual(await act("Оставить запись"), { ok: true, requests: [] });
    assert.ok(await page.$('audio[src*="/jobs/first/audio"]'));
    await act("Показать варианты");
    await page.evaluate(() => {
      document.body.dataset.approved = "yes";
    });
    assert.deepEqual((await act(sync)).requests, [{ allowTimingRecognition: true }]);
    await open('data-controls="true" data-job="failed" data-issue="conflict"');
    await page.waitForSelector("text/Событие «title» · фраза «Цены растут»");
    await page.waitForSelector("text/Проверьте привязку фразы");
    assert.equal(await page.$("text/" + sync), null);
    assert.deepEqual(await act("Выбрать другой дубль"), { ok: true, requests: [] });
    await page.waitForSelector('article[aria-label="Фрагмент 1"]');
    await open('data-editor="true"');
    const text = 'textarea[aria-label="Текст диктора"]';
    await page.waitForSelector(text);
    await page.focus(text);
    await page.keyboard.press("Home");
    for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
    await act("Пауза, с", "1.5");
    await act("Вставить паузу");
    assert.equal(
      await page.$eval(text, (el) => (el as HTMLTextAreaElement).value),
      "Привет[pause:1.5] мир",
    );
    process.stdout.write("PASS Narration dictionaries, speed, exact fit and recognition consent\n");
  } finally {
    await page.close();
  }
}
export async function checkStudio(browser: Browser, origin: string, folder: string) {
  await checkUpdateConfirmation(browser);
  await checkFragments(browser);
  await checkNarrationKey(browser);
  await checkAssembly(browser);
  await checkGemini(browser);
  const previewPath = "/api/bestgen/preview/";
  async function check(
    name: string,
    action: (page: Page) => Promise<void>,
    chat = idleChat,
    gates?: FixtureGates,
    freshFolder?: string,
    desktopUpdate?: { installedVersion: string; respond: () => Response },
    restoreFolder = !freshFolder,
  ) {
    const context = await browser.createBrowserContext();
    // Puppeteer request.respond buffers the body, so stream file events over HTTP.
    const events = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const path = new URL(request.url).pathname;
        if (!/^\/projects\/[a-f0-9]{64}\/watch$/.test(path))
          return new Response(null, { status: 404 });
        const response = await api.request(path, { signal: request.signal });
        response.headers.set("Access-Control-Allow-Origin", origin);
        return response;
      },
    });
    try {
      const page = await context.newPage();
      const failures: string[] = [];
      page.setDefaultTimeout(12_000);
      await page.setViewport({ width: 1543, height: 900 });
      await page.evaluateOnNewDocument(
        (site, fixtureFolder, restoreFolder, installedVersion) => {
          if (window.location.origin !== site || window.parent !== window) return;
          if (installedVersion)
            Object.assign(window, { __BESTGEN_DESKTOP_VERSION__: installedVersion });
          localStorage.setItem("bestgen.theme", "dark");
          if (localStorage.getItem("bestgen.workspace")) return;
          localStorage.setItem(
            "bestgen.workspace",
            JSON.stringify({
              state: {
                activeFolder: restoreFolder ? fixtureFolder : null,
                recentFolders: [fixtureFolder],
              },
              version: 0,
            }),
          );
        },
        origin,
        freshFolder ?? folder,
        restoreFolder,
        desktopUpdate?.installedVersion,
      );
      await page.setRequestInterception(true);
      page.on("request", (request) => {
        void (async () => {
          try {
            const url = new URL(request.url());
            if (url.origin === events.url.origin && url.pathname.endsWith("/watch"))
              return await request.continue();
            if (url.protocol === "data:" || url.protocol === "blob:")
              return await request.continue();
            if (
              url.origin !== origin &&
              !(
                url.pathname.startsWith(previewPath) &&
                url.origin === new URL(previewFrameUrl(url.pathname, origin)).origin
              )
            )
              return await request.abort();
            const prefix = "/api/bestgen";
            if (!url.pathname.startsWith(`${prefix}/`)) return await request.continue();
            const path = url.pathname.slice(prefix.length);
            if (path.endsWith("/watch") && gates?.disconnectOnce) {
              gates.disconnectOnce = false;
              return await request.respond({ status: 404 });
            }
            if (path.endsWith("/watch"))
              return await request.respond({
                status: 307,
                headers: { Location: new URL(path, events.url).href },
              });
            const response =
              path === "/desktop/update"
                ? (desktopUpdate?.respond() ?? Response.json({ status: "disabled" }))
                : await fixtureResponse(request, path, freshFolder ?? folder, chat, gates);
            if (!page.isClosed())
              await request.respond({
                status: response.status,
                headers: Object.fromEntries(response.headers),
                body: new Uint8Array(await response.arrayBuffer()),
              });
          } catch (error) {
            if (!page.isClosed() && !request.isInterceptResolutionHandled()) {
              failures.push(error instanceof Error ? error.message : String(error));
              await request.abort().catch(() => undefined);
            }
          }
        })();
      });
      try {
        await action(page);
        assert.deepEqual(failures, [], "The browser issued unexpected requests");
      } catch (error) {
        throw new Error(`${name} failed${failures.length ? ` (${failures.join("; ")})` : ""}`, {
          cause: error,
        });
      }
      process.stdout.write(`PASS ${name}\n`);
    } finally {
      await context.close();
      events.stop(true);
    }
  }

  const setupUrl =
    "https://github.com/kindyakov/bestgen/releases/download/v0.1.0-preview.6/Bestgen-windows-x64-setup.exe";
  const currentVersion = "0.1.0-preview.5";
  function mockUpdater(waitForDownload: boolean) {
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        async invoke(command: string, { version }: { version?: string } = {}) {
          if (command === "update_progress") {
            const progress = document.body.dataset.received;
            return progress ? [Number(progress) * 1048576, 400 * 1048576] : null;
          }
          document.body.dataset.command = command + ":" + version;
          if (waitForDownload && command === "prepare_update") {
            await new Promise<void>((ready) => {
              window.addEventListener("download-complete", () => ready(), { once: true });
            });
          }
        },
      },
    });
  }
  const available = {
    status: "available",
    currentVersion,
    version: "0.1.0-preview.6",
    downloadUrl: setupUrl,
  };
  let updateResponse: object = available;
  await check(
    "Desktop startup announces an update and settings can check again",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      const notice = '[data-slot="toast"]';
      await page.waitForSelector(notice, { visible: true });
      assert.ok(await page.$('[aria-label="Уведомления"]'));
      const title = await page.$eval(notice, (element) => element.textContent);
      assert.match(title ?? "", /Доступно обновление Bestgen/);
      assert.equal(await page.$(`${notice} a`), null);
      assert.match(title ?? "", /Обновить/);
      for (const theme of ["light", "dark"]) {
        const contrast = await page.$eval(
          '[data-slot="toast-action"]',
          (button, theme) => {
            document.documentElement.dataset.theme = theme;
            function luminance(color: string) {
              const [r = 0, g = 0, b = 0] = (color.match(/\d+/g) ?? []).map((channel) => {
                const x = Number(channel) / 255;
                return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
              });
              return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            }
            const style = getComputedStyle(button);
            const edge = luminance(
              parseFloat(style.borderWidth) ? style.borderColor : style.backgroundColor,
            );
            const panel = luminance(
              getComputedStyle(button.closest('[data-slot="toast"]')!).backgroundColor,
            );
            return (Math.max(edge, panel) + 0.05) / (Math.min(edge, panel) + 0.05);
          },
          theme,
        );
        assert.ok(contrast >= 3, `Toast action contrast in ${theme}: ${contrast}`);
      }
      await page.locator(`${notice} button[aria-label="Закрыть уведомление"]`).click();
      await page.waitForSelector(notice, { hidden: true });
      await page.waitForSelector(loader, { hidden: true });
      await page.locator('button[aria-label="Настройки"]').click();
      const section = 'section[aria-labelledby="desktop-update-title"]';
      const checkButton = `${section} button`;
      await page.waitForSelector(checkButton, { visible: true });
      assert.equal(
        await page.$eval(
          checkButton,
          (button) => button.getAttribute("aria-label") ?? button.textContent,
        ),
        "Проверить обновления",
      );
      const pressCheck = async () => {
        await page.focus(checkButton);
        await page.keyboard.press("Enter");
      };
      const status = (message: string) =>
        page.waitForFunction(
          (selector, text) => document.querySelector(selector)?.textContent === text,
          {},
          `${section} [role="status"]`,
          message,
        );
      updateResponse = { status: "current", currentVersion };
      await pressCheck();
      await status("У вас актуальная версия.");
      updateResponse = { status: "unavailable", currentVersion };
      await page.locator(checkButton).click();
      await status("Не удалось проверить обновления. Попробуйте ещё раз.");
      updateResponse = available;
      await pressCheck();
      await status("Доступна версия 0.1.0-preview.6.");
      const action = `${section} > button`;
      assert.equal(await page.$eval(action, (button) => button.textContent), "Обновить");
      await page.locator(action).click();
      await status("Не удалось подготовить обновление. Попробуйте ещё раз.");
      assert.equal(await page.$eval(action, (button) => button.textContent), "Повторить загрузку");
      await page.evaluate(() => {
        Object.assign(window, {
          __TAURI_INTERNALS__: {
            invoke: () =>
              Promise.reject("user-data:Перенесите данные из D:\\Studio\\runtime\\Мой проект"),
          },
        });
      });
      await page.locator(action).click();
      await status("Перенесите данные из D:\\Studio\\runtime\\Мой проект");
      assert.equal(await page.$(`${section} [data-agent-confirm]`), null);
      await page.evaluate(mockUpdater, false);
      await page.locator(action).click();
      await page.waitForSelector(`${section} [data-agent-confirm]`);
      await page.waitForSelector('[data-slot="toast"]', { hidden: true });
      assert.equal(
        await page.evaluate(() => document.body.dataset.command),
        "prepare_update:0.1.0-preview.6",
      );
      await page.focus(action);
      await page.keyboard.press("Enter");
      await status("Перезапускаем Bestgen…");
      assert.equal(
        await page.evaluate(() => document.body.dataset.command),
        "install_update:0.1.0-preview.6",
      );
    },
    idleChat,
    undefined,
    folder,
    { installedVersion: currentVersion, respond: () => Response.json(updateResponse) },
  );

  await check(
    "Desktop notification downloads in the background and waits for a restart click",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.evaluate(mockUpdater, true);
      const action = '[data-slot="toast-action"]';
      await page.waitForSelector(action, { visible: true });
      assert.equal(await page.$eval(action, (button) => button.textContent), "Обновить");
      await page.locator(action).click();
      await page.waitForSelector('body[data-command="prepare_update:0.1.0-preview.6"]');
      const bar = '[data-slot="toast"] [role="progressbar"]';
      await page.waitForSelector(bar + "[data-indeterminate]", { visible: true });
      for (const received of [140, 80, 400]) {
        await page.evaluate((bytes) => {
          document.body.dataset.received = String(bytes);
        }, received);
        await page.waitForSelector(`${bar}[aria-valuenow="${received / 4}"]`, { visible: true });
        const notice = await page.$eval('[data-slot="toast"]', (el) => el.textContent);
        assert.ok(notice?.includes(`${received} из 400 МиБ`));
        assert.ok(notice.includes(received === 400 ? "Проверяем файлы" : "Скачиваем обновление"));
        if (received === 140) {
          await page.locator('button[aria-label="Настройки"]').click();
          await page.waitForSelector(
            '[aria-labelledby="desktop-update-title"] [aria-valuenow="35"]',
            { visible: true },
          );
          await page.waitForSelector(bar, { hidden: true });
          await page.locator('[aria-label="Закрыть настройки"]').click();
          await page.waitForSelector(bar, { visible: true });
        }
      }
      await page.evaluate(() => window.dispatchEvent(new Event("download-complete")));
      await page.waitForFunction(
        (selector) =>
          document.querySelector(selector)?.textContent === "Установить и перезапустить",
        {},
        action,
      );
      assert.equal(
        await page.evaluate(() => document.body.dataset.command),
        "prepare_update:0.1.0-preview.6",
      );
      assert.ok(await page.$('[data-slot="toast"][data-agent-confirm]'));
      await page.locator(action).click();
      await page.waitForSelector('body[data-command="install_update:0.1.0-preview.6"]');
      assert.equal(new URL(page.url()).origin, origin);
    },
    idleChat,
    undefined,
    folder,
    { installedVersion: currentVersion, respond: () => Response.json(available) },
  );

  let attempts = 0;
  await check(
    "Desktop settings can retry when the startup request returns HTTP 503",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.locator('button[aria-label="Настройки"]').click();
      const section = 'section[aria-labelledby="desktop-update-title"]';
      const hasStatus = (message: string) =>
        page.waitForFunction(
          (selector, text) => document.querySelector(selector)?.textContent === text,
          {},
          `${section} [role="status"]`,
          message,
        );
      await hasStatus("Не удалось проверить обновления. Попробуйте ещё раз.");
      assert.match(
        await page.$eval(section, (element) => element.textContent ?? ""),
        /0\.1\.0-preview\.5/,
      );
      assert.equal(attempts, 1);
      await page.locator(`${section} button`).click();
      await hasStatus("Доступна версия 0.1.0-preview.6.");
      assert.equal(attempts, 2);
      assert.equal(
        await page.$eval(`${section} > button`, (button) => button.textContent),
        "Обновить",
      );
      assert.equal(await page.$('[data-slot="toast"]'), null);
    },
    idleChat,
    undefined,
    folder,
    {
      installedVersion: currentVersion,
      respond: () =>
        ++attempts === 1 ? new Response(null, { status: 503 }) : Response.json(available),
    },
  );

  const galleryFolder = await mkdtemp(join(folder, "gallery-"));
  try {
    await check(
      "Project templates play in the gallery and populate a new project",
      async (page) => {
        await page.emulateMediaFeatures([
          { name: "prefers-reduced-motion", value: "no-preference" },
        ]);
        await page.goto(origin, { waitUntil: "domcontentloaded" });
        const gallery = () => page.locator('button[aria-label="Выбрать шаблон"]').click();
        const figures = 'button[aria-label="Цифры"]';
        const closeGallery = 'button[aria-label="Закрыть галерею"]';
        const hoverPlayer = `${figures} hyperframes-player`;
        for (const format of ["16:9", "9:16"]) {
          const formatRadio = `input[name="launch-format"][value="${format}"]`;
          await page.locator(`label:has(${formatRadio})`).click();
          await page.waitForSelector(`${formatRadio}:checked`);
          await gallery();
          await page.waitForFunction(
            (selector, portrait) => {
              const poster = document.querySelector<HTMLImageElement>(selector);
              return (
                poster &&
                poster.naturalWidth > 0 &&
                (portrait
                  ? poster.naturalHeight > poster.naturalWidth
                  : poster.naturalWidth > poster.naturalHeight)
              );
            },
            {},
            `${figures} img`,
            format === "9:16",
          );
          await page.hover(`${figures} img`);
          await page.waitForFunction(
            (selector, format) => {
              const player = document.querySelector<
                HTMLElement & { currentTime: number; muted: boolean }
              >(selector);
              const source = player?.getAttribute("src");
              return (
                player &&
                source &&
                new URL(source, location.href).searchParams.get("format") === format &&
                player.muted &&
                player.currentTime > 0.15 &&
                player.parentElement &&
                getComputedStyle(player.parentElement).opacity === "1"
              );
            },
            {},
            hoverPlayer,
            format,
          );
          await page.hover('[data-slot="dialog-title"]');
          await page.waitForSelector(hoverPlayer, { hidden: true });

          if (format === "16:9") {
            await page.keyboard.press("Escape");
            await page.waitForSelector(closeGallery, { hidden: true });
          }
        }
        await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
        await page.click(figures);
        const playPreview = 'button[aria-label="Воспроизвести превью"]:enabled';
        await page.locator(playPreview).click();
        const frame = page
          .frames()
          .find((frame) => frame.url().includes("/templates/figures/preview"));
        assert.ok(frame);
        await frame.waitForFunction(() => {
          const scene = document.querySelector("#scene-2");
          return (
            scene &&
            getComputedStyle(scene).visibility === "visible" &&
            getComputedStyle(scene).display !== "none"
          );
        });
        await page.locator('button[aria-label="Приостановить превью"]').click();
        const back = await page.waitForFunction(() =>
          Array.from(document.querySelectorAll("button")).find(
            (button) => button.textContent?.trim() === "К шаблонам",
          ),
        );
        const backButton = back.asElement();
        assert.ok(backButton);
        await (await backButton.toElement("button")).click();
        await page.waitForFunction(
          () => document.activeElement?.getAttribute("aria-label") === "Цифры",
        );
        await page.keyboard.press("Escape");
        await page.waitForSelector(closeGallery, { hidden: true });
        await gallery();
        await page.waitForSelector('button[aria-label="Начальный проект"]');
        assert.equal(await page.$(`${figures}[aria-current="true"]`), null);
        await page.focus('button[aria-label="Начальный проект"]');
        await page.keyboard.press("Tab");
        assert.equal(
          await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
          "Яркий анонс",
        );
        async function replaceField(selector: string, value: string) {
          await page.click(selector);
          await page.keyboard.down("Control");
          await page.keyboard.press("a");
          await page.keyboard.up("Control");
          await page.keyboard.sendCharacter(value);
        }
        await page.locator('button[aria-label="Линейный график"]').click();
        const chartField = 'textarea[name="series"]';
        await page.waitForSelector(chartField, { visible: true });
        await replaceField(chartField, "Одна строка");
        await page.waitForFunction(() =>
          document
            .querySelector('[data-slot="dialog-content"] [role="alert"]')
            ?.textContent?.includes("от 2 до 12"),
        );
        const useDisabled = await page.evaluate(() =>
          Array.from(document.querySelectorAll("button")).some(
            (button) => button.textContent?.trim() === "Использовать шаблон" && button.disabled,
          ),
        );
        assert.equal(useDisabled, true);
        await replaceField(chartField, "Январь\t5\nФевраль\t18");
        const chartFrame = await page.waitForFrame(
          (frame) =>
            frame.url().includes("/templates/editorial-chart/preview") &&
            frame.url().includes("config="),
        );
        await chartFrame.waitForFunction(() =>
          document.querySelector("svg")?.textContent?.includes("Февраль"),
        );
        await page.locator('button[aria-label="К шаблонам"]').click();
        await page.click(figures);
        await page.locator('[aria-label="Сцена шаблона"]').click();
        await page.locator('[role="option"][id$="-option-2"]').click();
        const secondValue = 'input[name="scene-2-title"]';
        await page.waitForSelector(secondValue, { visible: true });
        await replaceField(secondValue, "+42%");
        const customized = await page.waitForFrame(
          (frame) =>
            frame.url().includes("/templates/figures/preview") && frame.url().includes("config="),
        );
        await customized.waitForFunction(() => {
          const scene = document.querySelector("#scene-2");
          return (
            scene?.querySelector("h1")?.textContent === "+42%" &&
            getComputedStyle(scene).visibility === "visible" &&
            getComputedStyle(scene).display !== "none"
          );
        });
        await confirmTemplate(page);
        await page.locator('button[aria-label="Выбрать шаблон, текущий Цифры"]').wait();
        await page.locator(manualProjectFolder).click();
        await page.locator("#manual-project-path input").fill(galleryFolder);
        await page.keyboard.press("Enter");
        await page.waitForSelector('section[aria-label="Таймлайн"]', { visible: true });
        const html = await readFile(join(galleryFolder, "index.html"), "utf8");
        assert.match(html, /12 480/);
        assert.match(html, /<h1>\+42%<\/h1>/);
        assert.match(html, /data-width="1080" data-height="1920"/);
      },
      idleChat,
      undefined,
      galleryFolder,
    );
  } finally {
    await rm(galleryFolder, { recursive: true, force: true });
  }

  await check("A busy preview frame leaves the studio responsive", async (page) => {
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(play, { visible: true });
    const frame = page.frames().find((frame) => frame.url().includes("/api/bestgen/preview/"));
    assert.ok(frame);
    assert.notEqual(new URL(frame.url()).origin, origin);
    const probe = await page.evaluateHandle(() => {
      const ticks: number[] = [];
      const timer = window.setInterval(() => ticks.push(Date.now()), 50);
      return { ticks, timer };
    });
    const { startedAt, finishedAt } = await frame.evaluate(() => {
      const startedAt = Date.now();
      while (Date.now() - startedAt < 1200) {
        // Stand in for a composition drawing a slow synchronous canvas frame.
      }
      return { startedAt, finishedAt: Date.now() };
    });
    const ticks = await probe.evaluate(({ ticks, timer }) => {
      clearInterval(timer);
      return ticks;
    });
    await probe.dispose();
    assert.ok(
      ticks.some((tick) => tick > startedAt && tick < finishedAt),
      "Studio's event loop did not run while the preview was busy",
    );
  });

  const open = holdRequest();
  const waitingPreview = holdRequest();
  await check(
    "Saved project restores while a slow preview loads",
    async (page) => {
      try {
        const isProjectOpen = (request: HTTPRequest) =>
          request.method() === "POST" &&
          new URL(request.url()).pathname === "/api/bestgen/projects/open";
        await Promise.all([
          page.waitForRequest(isProjectOpen),
          page.goto(origin, { waitUntil: "domcontentloaded" }),
        ]);
        await page.waitForSelector(loader, { visible: true });
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
        assert.equal(
          await page.evaluate(() => document.body.innerText.includes("Выбрать папку")),
          false,
        );
        const restored = page.waitForResponse(
          (response) => isProjectOpen(response.request()) && response.ok(),
        );
        const previewRequested = page.waitForRequest((request) => {
          const path = new URL(request.url()).pathname;
          return (
            request.method() === "GET" &&
            path.startsWith("/api/bestgen/preview/") &&
            path.endsWith("/index.html")
          );
        });
        open.release();
        await Promise.all([restored, previewRequested]);
        await page.waitForSelector(loader, { hidden: true });
        await page.waitForSelector('section[aria-label="Таймлайн"]', { visible: true });
        assert.equal(
          await page.$(play),
          null,
          "Preview unexpectedly loaded before its response was released",
        );
        assert.equal(
          await page.$eval(preview, (panel) => Boolean(panel.closest("[inert]"))),
          false,
        );
        const reported = page.waitForResponse(
          (response) => response.url().endsWith("/player-ready") && response.status() === 204,
        );
        waitingPreview.release();
        await reported;
        await page.waitForSelector(play, { visible: true });
      } finally {
        open.release();
        waitingPreview.release();
      }
    },
    idleChat,
    { open: open.wait, preview: waitingPreview.wait },
  );

  const sceneFolder = await mkdtemp(join(folder, "scene-"));
  const sceneFile = join(sceneFolder, "index.html");
  const sceneHtml = projectTemplateComposition("title", "16:9");
  try {
    const canvasScene = (version: number) =>
      sceneHtml.replace(
        "</main>",
        `<canvas data-bestgen-video-preview width="80" height="80" style="position:absolute;z-index:2"></canvas>
      <script>
        const ctx = document.querySelector("canvas").getContext("2d");
        function draw(time) {
          ctx.fillStyle = "rgb(" + Math.floor(time*20) + ",${version},0)";
          ctx.fillRect(0,0,80,80);
        }
        draw(0);
        let delayed=false;
        window.addEventListener("hf-seek", ({detail}) => {
          if (delayed || ![2,3].includes(${version}) || !detail.time) return draw(detail.time);
          delayed=true;
          detail.waitUntil(new Promise(resolve => {
            setTimeout(() => { draw(detail.time); resolve(); }, 350);
          }));
        });
      </script></main>`,
      );
    await writeFile(sceneFile, canvasScene(1));
    const gates: FixtureGates = {
      open: Promise.resolve(),
      preview: Promise.resolve(),
      disconnectOnce: true,
    };
    await check(
      "HTML canvas refresh preserves playback, paused time and visible frame",
      async (page) => {
        await page.setUserAgent({ userAgent: (await browser.userAgent()) + " YaBrowser/99.0" });
        const requests: string[] = [];
        page.on("request", (request) => requests.push(request.url()));
        const reconnected = page.waitForResponse(
          (response) => response.url().endsWith("/watch") && response.status() === 200,
        );
        const active = preview + " hyperframes-player:not([inert])";
        const pixel = () =>
          document.querySelector("canvas")!.getContext("2d")!.getImageData(0, 0, 1, 1).data;
        const currentFrame = () => {
          const frame = page.frames().find((frame) => frame.url().includes(previewPath));
          assert.ok(frame);
          return frame;
        };
        await page.goto(origin, { waitUntil: "domcontentloaded" });
        await page.waitForSelector(play, { visible: true });
        const original = currentFrame();
        await reconnected;
        await page.click(play);
        await original.waitForFunction(
          () =>
            document.querySelector("canvas")!.getContext("2d")!.getImageData(0, 0, 1, 1).data[0]! >
            35,
        );
        let outgoingTime = 0;
        const replace = async (version: number) => {
          const old = await page.$(active);
          assert.ok(old);
          const held = holdRequest();
          gates.preview = held.wait;
          const ready = page.waitForResponse(
            (response) => response.url().endsWith("/player-ready") && response.status() === 204,
          );
          try {
            await writeFile(sceneFile, canvasScene(version));
            await page.waitForSelector(preview + " hyperframes-player[inert]");
            assert.ok(
              await old.evaluate(
                (el) =>
                  el.isConnected &&
                  !el.hasAttribute("inert") &&
                  getComputedStyle(el).opacity === "1",
              ),
            );
          } finally {
            held.release();
          }
          await ready;
          outgoingTime = await old.evaluate((el) => Reflect.get(el, "currentTime") as number);
          assert.ok(!(await old.evaluate((el) => el.isConnected)));
          const frame = currentFrame();
          await frame.waitForFunction(
            (id) =>
              document.querySelector("canvas")?.getContext("2d")?.getImageData(0, 0, 1, 1)
                .data[1] === id,
            {},
            version,
          );
          return frame;
        };
        const playing = await replace(2);
        const pause = preview + ' button[aria-label="Пауза"]';
        await page.waitForSelector(pause, { visible: true });
        const first = (await playing.evaluate(pixel))[0]!;
        assert.ok(
          outgoingTime > 1 && Math.abs(first / 20 - outgoingTime) < 0.45,
          `Playback jumped from ${outgoingTime} to ${first / 20}`,
        );
        await playing.waitForFunction(
          (value) =>
            document.querySelector("canvas")!.getContext("2d")!.getImageData(0, 0, 1, 1).data[0]! >
            value + 2,
          {},
          first,
        );
        await page.click(pause);
        await page.waitForSelector(play, { visible: true });
        const before = (await playing.evaluate(pixel))[0]!;
        const paused = await replace(3);
        await page.waitForSelector(play, { visible: true });
        const after = (await paused.evaluate(pixel))[0]!;
        assert.ok(Math.abs(before - after) <= 3, `Paused position changed: ${before} to ${after}`);
        const held = holdRequest();
        const snapshot = Promise.withResolvers<string>();
        gates.afterRefresh = async (project) => {
          snapshot.resolve(project.previewUrl);
          await held.wait;
        };
        const finalReady = page.waitForResponse(
          (response) => response.url().endsWith("/player-ready") && response.status() === 204,
        );
        let stalePath: string;
        try {
          await writeFile(sceneFile, canvasScene(4));
          stalePath = await Promise.race([
            snapshot.promise,
            Bun.sleep(10000).then(() => {
              throw Error("Missing file event");
            }),
          ]);
          await writeFile(sceneFile, canvasScene(5));
          delete gates.afterRefresh;
          const manual = page.waitForRequest((request) => request.url().endsWith("/projects/open"));
          await page.click(preview + ' button[aria-label="Обновить превью"]');
          assert.equal(
            JSON.parse((await (await manual).fetchPostData()) ?? "{}").refreshOnly,
            true,
          );
        } finally {
          delete gates.afterRefresh;
          held.release();
        }
        await page.waitForFunction(
          (selector) => !document.querySelector(selector),
          {},
          preview + ' button[aria-label="Обновить превью"]:disabled',
        );
        await finalReady;
        assert.equal((await currentFrame().evaluate(pixel))[1], 5);
        assert.ok(
          !requests.some((url) => new URL(url).pathname === stalePath),
          "Loaded stale revision",
        );

        assert.ok(
          !requests.some(
            (url) => url.includes(".bestgen-preview.webm") || url.includes("bestgen-preview-frame"),
          ),
        );
      },
      idleChat,
      gates,
      sceneFolder,
      undefined,
      true,
    );
    await writeFile(sceneFile, sceneHtml);
    await check(
      "Text double-click edits the frame and a timeline scene scopes the chat request",
      async (page) => {
        await page.goto(origin, { waitUntil: "domcontentloaded" });
        await page.waitForSelector(play, { visible: true });
        await page.waitForSelector(loader, { hidden: true });
        const frame = page.frames().find((frame) => frame.url().includes("/preview/"));
        assert.ok(frame);
        async function doubleClickHeading() {
          const heading = await page
            .frames()
            .find((item) => item.url().includes(previewPath))
            ?.waitForSelector("#scene-1 h1", { visible: true });
          assert.ok(heading);
          const point = await heading!.evaluate((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            const line = range.getClientRects()[0];
            if (!line) throw new Error("The heading has no rendered text");
            return {
              x: (line.left + line.width / 2) / window.innerWidth,
              y: (line.top + line.height / 2) / window.innerHeight,
            };
          });
          const rect = await page.$eval(`${preview} hyperframes-player`, (element) =>
            (element as HTMLElement & { iframeElement: HTMLIFrameElement }).iframeElement
              .getBoundingClientRect()
              .toJSON(),
          );
          await page.mouse.click(
            rect.left + rect.width * point.x,
            rect.top + rect.height * point.y,
            {
              count: 2,
            },
          );
        }
        const editor = '[aria-label="Правка текста в кадре"]';
        const text = `${editor} textarea`;
        await doubleClickHeading();
        await page.waitForSelector(text, { visible: true });
        assert.equal(await page.$eval(text, (element) => element === document.activeElement), true);
        await page.locator(text).fill("Отменённая правка");
        await writeFile(join(sceneFolder, "note.txt"), "change");
        await page.waitForSelector(editor + ' [role="alert"]');
        assert.equal(
          await page.$eval(text, (el) => (el as HTMLTextAreaElement).value),
          "Отменённая правка",
        );
        assert.ok(await page.$(editor + ' button[type="submit"]:disabled'));
        const swapped = page.waitForResponse(
          (response) => response.url().endsWith("/player-ready") && response.status() === 204,
        );
        await page.keyboard.press("Escape");
        await page.waitForSelector(editor, { hidden: true });
        assert.equal(await readFile(sceneFile, "utf8"), sceneHtml);
        await swapped;
        await doubleClickHeading();
        await page.locator(text).fill("Новый заголовок");
        const saved = page.waitForResponse(
          (response) => response.url().endsWith("/canvas") && response.ok(),
        );
        await page.keyboard.down("Control");
        await page.keyboard.press("Enter");
        await page.keyboard.up("Control");
        const updated = (await (await saved).json()) as { projectId: string; revision: string };
        await page.waitForSelector(editor, { hidden: true });
        const html = await readFile(sceneFile, "utf8");
        assert.ok(html.includes(">Новый заголовок</h1>"));
        assert.ok(html.includes(">В центре внимания</h1>"));

        const editScene = 'button[aria-label="Править эту сцену"]';
        const clip = '[aria-label="Таймлайн"] [data-clip-start="0"]';
        const chatInput = '[data-slot="composer"] [contenteditable="true"]';
        await page.locator(clip).click();
        await page.locator(editScene).click();
        await page.waitForFunction(
          (selector) => document.querySelector(selector) === document.activeElement,
          {},
          chatInput,
        );
        const clear = 'button[aria-label="Убрать выбранную сцену"]';
        await page.waitForSelector(clear, { visible: true });
        await page.keyboard.type("Замени заголовок");
        await page.locator(clear).click();
        await page.waitForSelector(clear, { hidden: true });
        assert.equal(
          await page.$eval(chatInput, (element) => element.textContent),
          "Замени заголовок",
        );
        await page.locator(editScene).click();
        const sending = page.waitForRequest((request) =>
          new URL(request.url()).pathname.endsWith("/chat/codex/send"),
        );
        await page.keyboard.press("Enter");
        const request = await sending;
        const body = JSON.parse((await request.fetchPostData()) ?? "{}");
        const timeline = await (
          await api.request(`/projects/${updated.projectId}/timeline/${updated.revision}`)
        ).json();
        const expected = timeline.elements.find(
          (item: { startTime: number }) => item.startTime === 0,
        );
        assert.ok(expected);
        assert.deepEqual(body.scene, { id: expected.id, revision: updated.revision });
        assert.equal(body.operation, "edit");
        assert.equal(body.text, "Замени заголовок");
        await page.waitForSelector(clear, { hidden: true });
      },
      idleChat,
      undefined,
      sceneFolder,
      undefined,
      true,
    );
  } finally {
    await rm(sceneFolder, { recursive: true, force: true });
  }

  await check("Workspace panels resize with pointer and keyboard", async (page) => {
    const widthHandle = '[role="separator"][aria-label="Изменить ширину чата и монтажной области"]';
    const heightHandle =
      '[role="separator"][aria-label="Изменить высоту предпросмотра и таймлайна"]';
    const timeline = 'section[aria-label="Таймлайн"]';
    const chat = ".bestgen-chat";
    const size = (selector: string, dimension: "width" | "height") =>
      page.$eval(selector, (element, axis) => element.getBoundingClientRect()[axis], dimension);

    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(play, { visible: true });
    await page.waitForSelector(timeline, { visible: true });
    const workspace = '[data-slot="resizable"][aria-label="Ширина панелей студии"]';
    assert.equal(
      await page.$eval(workspace, (group) => getComputedStyle(group).borderTopWidth),
      "0px",
    );
    for (const selector of [preview, timeline, chat]) {
      assert.equal(
        await page.$eval(selector, (panel) => getComputedStyle(panel.parentElement!).paddingTop),
        "0px",
      );
    }
    const initialChatWidth = await size(chat, "width");
    const initialPreviewWidth = await size(preview, "width");
    const handle = await page.waitForSelector(widthHandle, { visible: true });
    const bounds = await handle?.boundingBox();
    assert.ok(bounds);
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 100, y, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(
      (selector, width) =>
        document.querySelector(selector)!.getBoundingClientRect().width > width + 50,
      {},
      chat,
      initialChatWidth,
    );
    const previewWidth = await size(preview, "width");
    assert.ok(previewWidth < initialPreviewWidth - 50);
    assert.equal(previewWidth, await size(timeline, "width"));

    const initialTimelineHeight = await size(timeline, "height");
    const initialPreviewHeight = await size(preview, "height");
    await page.focus(heightHandle);
    await page.keyboard.press("ArrowUp");
    await page.waitForFunction(
      (selector, height) =>
        document.querySelector(selector)!.getBoundingClientRect().height > height,
      {},
      timeline,
      initialTimelineHeight,
    );
    assert.ok((await size(preview, "height")) < initialPreviewHeight);

    const chatWidth = await size(chat, "width");
    const timelineHeight = await size(timeline, "height");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(timeline, { visible: true });
    assert.ok(Math.abs((await size(chat, "width")) - chatWidth) < 1);
    assert.ok(Math.abs((await size(timeline, "height")) - timelineHeight) < 1);

    await page.setViewport({ width: 445, height: 630 });
    await page.waitForSelector(widthHandle, { hidden: true });
    await page.waitForSelector(heightHandle, { hidden: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  });

  await check("Sidebar switches panels without closing or undimming the editor", async (page) => {
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(play, { visible: true });
    await page.waitForSelector(loader, { hidden: true });
    const trigger = (name: string) => `${sidebar} button[aria-label="${name}"]`;
    const previewBounds = () =>
      page.$eval(preview, (element) => {
        const { x, width } = element.getBoundingClientRect();
        return { x, width };
      });
    const originalBounds = await previewBounds();
    await page.click(trigger("Проекты"));
    await page.waitForFunction(
      (selector) => Number(getComputedStyle(document.querySelector(selector)!).opacity) === 1,
      {},
      backdrop,
    );
    const panel = await page.waitForSelector(sidePanel);
    assert.ok(panel, "Projects panel did not open");
    const position = () =>
      panel.evaluate((element) => {
        const { x, y, width } = element.getBoundingClientRect();
        return { x, y, width };
      });
    const originalPosition = await position();
    await panel.evaluate((element) => {
      const observer = new MutationObserver(() => {
        if (!element.hasAttribute("data-open")) element.setAttribute("data-smoke-closed", "");
      });
      observer.observe(element, { attributeFilter: ["data-open"] });
    });
    for (const section of ["Библиотека", "Файлы проекта", "Проекты"]) {
      await page.click(trigger(section));
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.getAttribute("aria-expanded") === "true",
        {},
        trigger(section),
      );
      const intact: boolean = await panel.evaluate(
        (element, shade) =>
          element.isConnected &&
          !element.hasAttribute("data-smoke-closed") &&
          Number(getComputedStyle(document.querySelector(shade)!).opacity) === 1,
        backdrop,
      );
      assert.equal(intact, true, `${section} closed the panel or cleared the backdrop`);
      assert.deepEqual(await position(), originalPosition, `${section} moved the panel`);
      assert.deepEqual(await previewBounds(), originalBounds);
      const action = {
        Библиотека: 'button[aria-label="Подключить библиотеку"]',
        "Файлы проекта": 'button[aria-label="В Проводнике"]',
        Проекты: 'button[aria-label="Открыть папку"]',
      }[section];
      await page.waitForSelector(`${sidePanel} ${action}`, { visible: true });
    }
    await page.keyboard.press("Escape");
    await page.waitForSelector(sidePanel, { hidden: true });
    await page.waitForFunction(
      (selector) => Number(getComputedStyle(document.querySelector(selector)!).opacity) === 0,
      {},
      backdrop,
    );

    await page.setViewport({ width: 390, height: 740 });
    await page.locator(trigger("Проекты")).click();
    await page.locator(`${sidePanel} button[aria-label="Открыть папку"]`).click();
    const projectDialog = '[data-slot="dialog-content"]:has(button[aria-label="Выбрать шаблон"])';
    await page.waitForSelector(projectDialog, { visible: true });
    assert.ok(
      await page.$eval(projectDialog, (dialog) => {
        const { left, right } = dialog.getBoundingClientRect();
        return left > 0 && right < innerWidth && dialog.scrollWidth <= dialog.clientWidth;
      }),
      "Open project dialog overflows the narrow viewport",
    );
    const manualPath = `${projectDialog} #manual-project-path input`;
    await page.locator(manualProjectFolder).click();
    await page.waitForFunction(
      (selector) => document.querySelector(selector) === document.activeElement,
      {},
      manualPath,
    );
    await page.locator(manualPath).fill(folder);
    await page.locator(`${projectDialog} button[type="submit"]`).click();
    await page.waitForSelector(projectDialog, { hidden: true });
  });

  const variantGates = { open: Promise.resolve(), preview: Promise.resolve() };
  await check(
    "Project header creates, duplicates, renames, restores, and deletes video variants",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(play, { visible: true });
      await page.waitForSelector(loader, { hidden: true });
      const header = await page.$eval("header", (element) => element.innerText);
      assert.match(header, /Проект/);
      assert.match(header, /Расположение/);

      const active = (name: string) =>
        page.waitForSelector(`header button[aria-pressed="true"][title="${name}"]`, {
          visible: true,
        });
      async function clickMenuItem(name: string) {
        const handle = await page.waitForFunction(
          (name) =>
            [
              ...document.querySelectorAll<HTMLElement>(
                '[role="menuitem"], [role="menuitemradio"]',
              ),
            ].find(
              (item) => (item.getAttribute("aria-label") ?? item.textContent?.trim()) === name,
            ),
          {},
          name,
        );
        const item = handle.asElement() as ElementHandle<HTMLElement> | null;
        assert.ok(item);
        await item.click();
      }
      const variantName = '[role="dialog"] input';
      const submit = '[role="dialog"] button[type="submit"]';
      await page.locator('button[aria-label="Создать вариант"]').click();
      await page.locator(variantName).fill(sampleVariant);
      await page.locator('[role="dialog"] button[aria-label="Выбрать шаблон"]').click();
      await page.locator('button[aria-label="Цифры"]').click();
      await confirmTemplate(page);
      await page.locator('button[aria-label="Выбрать шаблон, текущий Цифры"]').wait();
      assert.equal(
        await page.$eval(variantName, (input) => (input as HTMLInputElement).value),
        sampleVariant,
      );
      await page.locator(submit).click();
      await active(sampleVariant);
      async function openVoice() {
        await page.locator(`${sidebar} button[aria-label="Файлы проекта"]`).click();
        await page.locator("text/narration.md").click();
        await page.locator("text/Голос диктора").click();
      }
      async function closeVoice() {
        await page.locator('[data-open] > header button[aria-label="Закрыть документ"]').click();
        await page.waitForSelector('[role="dialog"]', { hidden: true });
        if (await page.$(sidePanel)) await page.keyboard.press("Escape");
      }
      async function chooseVoice(value: string) {
        await page.locator('input[placeholder="Выберите или введите голос"]').fill(value);
        await page.keyboard.press("Escape");
        await page.locator("text/Сохранить для варианта").click();
        await page.waitForSelector(`text/Вариант · ${value} ·`);
        await closeVoice();
      }
      await openVoice();
      await page.locator("text/Настроить для варианта").click();
      await page.locator('[aria-label="Провайдер озвучки"]').click();
      await page.locator("text/PolzaAI").click();
      await chooseVoice("alloy");
      await page.waitForSelector('[role="dialog"]', { hidden: true });
      await page.locator(variantTrigger).click();
      await clickMenuItem("Дублировать");
      const name = await page.locator(variantName).waitHandle();
      assert.equal(await name.evaluate((input) => (input as HTMLInputElement).value), sampleCopy);
      await page.locator(submit).click();
      await active(sampleCopy);
      await page.waitForSelector('[role="dialog"]', { hidden: true });

      await openVoice();
      await page.waitForSelector("text/Вариант · alloy ·");
      await chooseVoice("ash");
      await page.locator(`header button[title="${sampleVariant}"]`).click();
      await active(sampleVariant);
      await openVoice();
      await page.waitForSelector("text/Вариант · alloy ·");
      await closeVoice();
      await page.locator(`header button[title="${sampleCopy}"]`).click();
      await active(sampleCopy);
      const switching = holdRequest();
      variantGates.open = switching.wait;
      try {
        await page.locator('header button[title="Основной"]').click();
        await page.waitForSelector('header button[title="Основной"][aria-busy="true"]:disabled');
        await active(sampleCopy);
        assert.match(await page.$eval("header", (element) => element.innerText), /Открываем…/);
      } finally {
        switching.release();
      }
      await active("Основной");
      assert.equal(await page.$('header button[aria-busy="true"]'), null);
      await page.locator(`button[aria-label="Действия с вариантом ${sampleCopy}"]`).click();
      const copyOption = await page.waitForSelector('[role="menu"]');
      assert.match((await copyOption?.evaluate((item) => item.textContent ?? "")) ?? "", /9:16/);
      await active("Основной");
      await page.keyboard.press("Escape");
      await page.locator(`header button[title="${sampleCopy}"]`).click();
      await active(sampleCopy);
      await page.reload({ waitUntil: "domcontentloaded" });
      await active(sampleCopy);
      await page.waitForSelector(play, { visible: true });
      await page.waitForSelector(loader, { hidden: true });
      const displayed = await page.waitForSelector(`${preview} hyperframes-player`, {
        visible: true,
      });
      assert.ok(displayed);
      await openVoice();
      await page.waitForSelector("text/Вариант · ash ·");
      await closeVoice();
      await page.locator(variantTrigger).click();
      await clickMenuItem("Переименовать");
      await page.locator(variantName).fill(renamedCopy);
      await page.locator(submit).click();
      await active(renamedCopy);
      await page.waitForSelector('[role="dialog"]', { hidden: true });
      assert.equal(await displayed.evaluate((player) => player.isConnected), true);

      const confirmation = '[role="alertdialog"]';
      await page.locator(variantTrigger).click();
      await clickMenuItem("Удалить");
      await page.locator(`${confirmation} button:first-of-type`).click();
      await page.waitForSelector(confirmation, { hidden: true });
      await active(renamedCopy);
      await page.locator(variantTrigger).click();
      await clickMenuItem("Удалить");
      const confirm = page.locator(`${confirmation} button:last-of-type`);
      assert.match(
        await (await confirm.waitHandle()).evaluate((button) => button.textContent ?? ""),
        /Удалить вариант/,
      );
      await confirm.click();
      await page.waitForSelector(confirmation, { hidden: true });
      await active("Основной");
      await page.waitForSelector(`header button[title="${sampleVariant}"]`);
      assert.equal(await page.$(`header button[title="${renamedCopy}"]`), null);
      await page.locator(variantTrigger).click();
      const menu = await page.$eval('[role="menu"]', (element) => element.textContent ?? "");
      assert.ok(!menu.includes("Удалить"));
    },
    idleChat,
    variantGates,
  );

  await check(
    "Narration suggests voices by model and plays a sample of the selected voice",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.locator('button[aria-label="Настройки"]').click();
      const voice = 'input[placeholder="Выберите или введите голос"]';
      const option = '[role="option"]';
      const model = 'input[placeholder="По умолчанию"]';
      const trigger = 'button[aria-label="Показать подсказки голосов"]';
      const valueOf = (selector: string) =>
        page.$eval(selector, (element) => (element as HTMLInputElement).value);

      await page.waitForSelector(model);
      assert.equal(await valueOf(model), "legacy/model");
      const manualVoice = 'input[placeholder="Идентификатор голоса"]';
      assert.equal(await valueOf(manualVoice), "old-voice");
      await page.waitForSelector("text/Встроенный каталог");
      await page.locator('button[aria-label="Показать подсказки моделей"]').click();
      await page.waitForSelector(option, { visible: true });
      assert.deepEqual(
        await page.$$eval(option, (items) => items.map((item) => item.textContent)),
        ["x-ai/grok-voice-tts-1.0"],
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector(option, { hidden: true });
      await page.locator("text/Обновить каталог").click();
      await page.waitForSelector("::-p-text(Каталог обновлён)");
      assert.equal(await valueOf(model), "legacy/model");
      assert.equal(await valueOf(manualVoice), "old-voice");
      await page.locator("text/Выбрать x-ai/grok-voice-tts-1.0").click();
      assert.equal(await valueOf(model), "x-ai/grok-voice-tts-1.0");
      await page.locator(trigger).click();
      await page.waitForSelector(option, { visible: true });
      assert.deepEqual(
        await page.$$eval(option, (items) => items.map((item) => item.textContent)),
        ["eve", "ara", "rex", "sal", "leo"],
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector(option, { hidden: true });
      await page.locator(model).fill("qwen/qwen-audio-3.1-tts-flash");
      await page.locator(voice).fill("veter");
      const russianVoice = "qwen-audio-3.1-tts-flash-veter_ru";
      const selected = await page.waitForFunction(
        (selector, value) =>
          [...document.querySelectorAll(selector)].find(
            (item) => item.textContent === value && item.getClientRects().length,
          ),
        {},
        option,
        russianVoice,
      );
      const suggestion = selected.asElement() as ElementHandle<HTMLElement> | null;
      assert.ok(suggestion);
      await suggestion.click();
      assert.equal(await valueOf(voice), russianVoice);

      const listen = 'button[aria-label="Послушать выбранный голос"]';
      const listenLabelFits = () =>
        page.$eval(listen, (button) => {
          const buttonBounds = button.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(button);
          const contentBounds = range.getBoundingClientRect();
          return contentBounds.left > buttonBounds.left && contentBounds.right < buttonBounds.right;
        });
      assert.equal(await listenLabelFits(), true);
      await page.locator(listen).click();
      const sample = 'audio[aria-label="Пример выбранного голоса"]';
      const samplePlayer = await page.waitForSelector(sample, { visible: true });
      assert.ok(samplePlayer);
      await page.waitForFunction(
        (selector) => (document.querySelector<HTMLAudioElement>(selector)?.currentTime ?? 0) > 0.1,
        {},
        sample,
      );

      await page.locator(model).fill("qwen/qwen-audio-3.1-tts-next");
      await page.waitForSelector(sample, { hidden: true });
      assert.equal(await samplePlayer.evaluate((player) => player.paused), true);
      await page.waitForSelector(trigger, { hidden: true });
      await page.locator(manualVoice).fill("custom-voice");
      assert.equal(await valueOf(manualVoice), "custom-voice");
      await page.setViewport({ width: 445, height: 630 });
      assert.equal(await listenLabelFits(), true, "Listen label overflows in the narrow drawer");
      await page.locator('[aria-label="Провайдер озвучки"]').click();
      await page.locator("text/PolzaAI").click();
      await page.waitForSelector(voice);
      assert.equal(await valueOf(voice), "missing");
      await page.locator("text/Выбрать alloy").click();
      assert.equal(await valueOf(voice), "alloy");
    },
  );

  await check(
    "Timeline selection, properties and a rejected edit keep the editor in place",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      const panel = 'section[aria-label="Таймлайн"]';
      const clip = `${panel} [data-clip="true"][data-clip-start="0"]`;
      const properties = '[data-slot="popover-content"][data-open]';
      const duration = `${properties} input[aria-label="Длительность, с"]`;
      await page.waitForSelector(clip, { visible: true });
      const geometry = () =>
        page.$eval(panel, (section) => {
          const { y, height, x } = section.getBoundingClientRect();
          const firstClip = section.querySelector('[data-clip="true"][data-clip-start="0"]')!;
          return { y, height, gutter: firstClip.getBoundingClientRect().x - x };
        });
      const before = await geometry();
      await page.locator(clip).click();
      assert.deepEqual(await geometry(), before, "Selecting a clip changed the timeline geometry");
      const propertiesButton = `${panel} button[aria-label="Свойства клипа"]`;
      assert.equal(
        await page.$eval(propertiesButton, (button) => {
          const bounds = button.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(button);
          const contents = range.getBoundingClientRect();
          return contents.left > bounds.left && contents.right < bounds.right;
        }),
        true,
        "The properties icon and label overflow their button",
      );
      await page.locator(propertiesButton).click();
      await page.waitForSelector(duration, { visible: true });
      assert.deepEqual(
        await geometry(),
        before,
        "Opening properties changed the timeline geometry",
      );
      await page.locator(duration).fill("9");
      await page.keyboard.press("Tab");
      await page.click(`${properties} button[type="submit"]`);
      await page.waitForSelector(`${panel} [role="alert"]`, { visible: true });
      assert.match(
        await page.$eval(`${panel} [role="alert"]`, (error) => error.textContent ?? ""),
        /Клип должен находиться внутри длительности композиции/,
      );
      assert.deepEqual(await geometry(), before, "Error changed the timeline geometry");
      assert.ok(before.gutter <= 48, `The first clip starts after ${before.gutter}px of gutter`);
      await page.keyboard.press("Escape");
      await page.waitForSelector(properties, { hidden: true });
      assert.deepEqual(
        await geometry(),
        before,
        "Closing properties changed the timeline geometry",
      );
      await page.waitForSelector(play, { visible: true });
      const activePlayer = `${preview} hyperframes-player:not([inert])`;
      const soundButton = `${preview} button[aria-label="Звук предпросмотра"]`;
      const slider = 'input[aria-label="Громкость предпросмотра"]';
      assert.equal(await page.$(slider), null, "Volume slider takes up playback toolbar space");
      await page.locator(soundButton).click();
      await page.waitForSelector(slider);
      await page.focus(slider);
      await page.keyboard.press("Home");
      await page.keyboard.press("ArrowRight");
      const sound = () =>
        page.$eval(activePlayer, (element) => {
          const player = element as HTMLElement & { muted: boolean; volume: number };
          return { muted: player.muted, volume: player.volume };
        });
      assert.deepEqual(await sound(), { muted: false, volume: 0.01 });
      await page.locator('button[aria-label="Выключить звук"]').click();
      assert.deepEqual(await sound(), { muted: true, volume: 0.01 });
      await page.keyboard.press("Escape");
      await page.waitForSelector(slider, { hidden: true });

      const trackHidden = `${panel} button[aria-label^="Show track"]`;
      const trackVisible = `${panel} button[aria-label^="Hide track"]`;
      async function toggleTrack(button: string, shown: string, hidden: boolean) {
        const oldPlayer = await page.$(activePlayer);
        assert.ok(oldPlayer);
        await page.locator(button).click();
        await page.waitForSelector(shown, { visible: true });
        await page.waitForFunction((previous) => !previous.isConnected, {}, oldPlayer);
        await page.waitForSelector(activePlayer, { visible: true });
        const frame = page.frames().find((frame) => frame.url().includes("/preview/"));
        assert.ok(frame);
        await frame.waitForFunction(
          (hide) => {
            const firstClip = document.querySelector('.clip[data-start="0"]');
            if (!firstClip || firstClip.hasAttribute("data-hidden") !== hide) return false;
            const style = getComputedStyle(firstClip);
            return (style.display === "none" || style.visibility === "hidden") === hide;
          },
          {},
          hidden,
        );
      }
      await toggleTrack(trackVisible, trackHidden, true);
      assert.deepEqual(await sound(), { muted: true, volume: 0.01 });
      await toggleTrack(trackHidden, trackVisible, false);
    },
  );

  async function ctrlClickProjectFile(page: Page, selector: string, suffix: string) {
    await page.evaluate(() => {
      const originalOpen = window.open;
      window.open = (url, target, features) => {
        window.open = originalOpen;
        document.documentElement.dataset.openedFileUrl = String(url);
        document.documentElement.dataset.openedFileTarget = target;
        document.documentElement.dataset.openedFileFeatures = features;
        return null;
      };
    });
    await page.keyboard.down("Control");
    try {
      await page.locator(selector).click();
    } finally {
      await page.keyboard.up("Control");
    }
    const { openedFileUrl, openedFileTarget, openedFileFeatures } = await page.evaluate(() => ({
      ...document.documentElement.dataset,
    }));
    assert.ok(openedFileUrl && openedFileUrl.startsWith("/api/bestgen/preview/"));
    assert.ok(openedFileUrl.endsWith(suffix), `Unexpected URL ${openedFileUrl}`);
    assert.equal(openedFileTarget, "_blank");
    assert.equal(openedFileFeatures, "noopener");
    const status = await page.evaluate(async (url) => (await fetch(url)).status, openedFileUrl);
    assert.equal(status, 200);
  }

  const narrationText = "**Сегодня** отправляемся к морю.";
  const scenarioText = [
    "## Вокзал",
    "",
    "- Первая сцена",
    "",
    "| Кадр | Длительность |",
    "| --- | --- |",
    ...Array.from({ length: 18 }, (_, index) => `| Кадр ${index + 1} | 5 секунд |`),
  ].join("\n");
  const scenarioFile = join(folder, "scenario.md");
  await Promise.all([
    writeFile(join(folder, "narration.md"), narrationText),
    writeFile(scenarioFile, scenarioText),
  ]);
  await check(
    "Chat document links open formatted Markdown and preserve edits across views",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      const workspaceUrl = page.url();
      await ctrlClickProjectFile(
        page,
        `${transcript} a[href="/scenario.md#L1"]`,
        "/scenario.md#L1",
      );
      assert.equal(page.url(), workspaceUrl);
      const dialog = '[role="dialog"][data-open]';
      const activePanel = `${dialog} [role="tabpanel"][data-selected]`;
      const tabs = `${dialog} [role="tablist"][aria-label="Режим документа"]`;
      const previewTab = `${tabs} [role="tab"]:first-child`;
      const editTab = `${tabs} [role="tab"]:last-child`;
      const expectDocument = async (label: string, value: string) => {
        const editor = `${dialog} textarea[aria-label="${label}"]`;
        await page.waitForSelector(editor, { visible: true });
        await page.waitForFunction(
          (selector, text) => document.querySelector<HTMLTextAreaElement>(selector)?.value === text,
          {},
          editor,
          value,
        );
        assert.equal(page.url(), workspaceUrl);
      };

      await page.locator(`${transcript} a[href="/narration.md"]`).click();
      const emphasis = `${activePanel} [data-streamdown="strong"]`;
      await page.waitForSelector(emphasis, { visible: true });
      assert.equal(await page.$eval(emphasis, (element) => element.textContent), "Сегодня");
      assert.equal(await page.$(`${dialog} textarea`), null);
      await page.click(`${dialog} button[aria-label="Закрыть документ"]`);
      await page.waitForSelector(dialog, { hidden: true });

      const scenario = await page.waitForSelector(`${transcript} a[href="/scenario.md#L1"]`);
      assert.ok(scenario);
      await scenario.focus();
      await page.keyboard.press("Enter");
      await page.waitForSelector(`${activePanel} table`, { visible: true });
      assert.equal(
        await page.$eval(`${activePanel} h2`, (element) => element.textContent),
        "Вокзал",
      );
      assert.equal(
        await page.$eval(activePanel, (panel) => {
          const dialog = panel.closest('[role="dialog"]')!;
          const content = panel.firstElementChild!;
          return (
            getComputedStyle(panel).backgroundColor === getComputedStyle(dialog).backgroundColor &&
            getComputedStyle(content).backgroundColor === "rgba(0, 0, 0, 0)" &&
            content.getBoundingClientRect().left > panel.getBoundingClientRect().left
          );
        }),
        true,
        "The Markdown surface must span the dialog with inset content",
      );
      assert.equal(
        await page.$eval(`${activePanel} table`, (table) => {
          const viewport = table.parentElement!;
          return viewport.scrollHeight === viewport.clientHeight;
        }),
        true,
        "The table has a nested vertical scrollbar",
      );
      await page.click(`${activePanel} button[title="View fullscreen"]`);
      const expanded = `${dialog} ${fullscreenTable}`;
      await page.waitForSelector(expanded, { visible: true });
      assert.equal(
        await page.$eval(expanded, (element) => {
          const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
          const { width, height } = element.getBoundingClientRect();
          return element.contains(hit) && width === innerWidth && height === innerHeight;
        }),
        true,
        "The expanded table does not cover the document dialog",
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector(expanded, { hidden: true });
      await page.waitForSelector(`${activePanel} table`, { visible: true });
      await page.focus(previewTab);
      await page.keyboard.press("ArrowRight");
      await expectDocument("Сценарий", scenarioText);
      const draft = `${scenarioText}\n\n## Черновик второй сцены`;
      await page.locator(`${dialog} textarea`).fill(draft);
      await page.locator(previewTab).click();
      const editedHeading = `${activePanel} h2:last-child`;
      await page.waitForSelector(editedHeading, { visible: true });
      assert.equal(
        await page.$eval(editedHeading, (element) => element.textContent),
        "Черновик второй сцены",
      );
      assert.equal(await readFile(scenarioFile, "utf8"), scenarioText);
      await page.keyboard.press("Escape");
      await page.waitForSelector(dialog, { hidden: true });

      await page.click(`${sidebar} button[aria-label="Файлы проекта"]`);
      await page
        .locator(`${sidePanel} button[aria-haspopup="dialog"]`)
        .filter((button) => button.textContent?.trim() === "scenario.md")
        .click();
      await page.waitForSelector(editedHeading, { visible: true });
      await page.locator(editTab).click();
      await expectDocument("Сценарий", draft);
      await page.keyboard.down("Control");
      await page.keyboard.press("s");
      await page.keyboard.up("Control");
      await page.waitForSelector(`${dialog} [role="status"]`, { visible: true });
      assert.equal(await readFile(scenarioFile, "utf8"), draft);
    },
    {
      ...idleChat,
      messages: [
        {
          id: "document-links",
          role: "agent",
          text: "Подготовил [текст озвучки](./narration.md) и [посекундный сценарий](./scenario.md#L1).",
        },
      ],
    },
  );

  const audioFolder = join(folder, "assets", "narration");
  await mkdir(audioFolder, { recursive: true });
  await Promise.all([
    writeFile(join(audioFolder, "intro.mp3"), silentMp3(80)),
    writeFile(join(audioFolder, "reply 2.mp3"), silentMp3(120)),
  ]);
  await check(
    "Generated audio links play separate files inside the studio",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      const workspaceUrl = page.url();
      await ctrlClickProjectFile(
        page,
        `${transcript} a[href="/assets/narration/reply%202.mp3"]`,
        "/assets/narration/reply%202.mp3",
      );
      const dialog = '[role="dialog"][data-open]';
      const audio = `${dialog} audio[aria-label="Воспроизведение записи"]`;
      const expectAudio = async (label: string, file: string) => {
        assert.equal(await page.$eval(`${dialog} h2`, (element) => element.textContent), label);
        const player = await page.waitForSelector(audio, { visible: true });
        assert.ok(player);
        await player.evaluate(async (element, expectedFile) => {
          const media = element as HTMLAudioElement;
          if (!media.src.includes("/api/bestgen/preview/") || !media.src.endsWith(expectedFile)) {
            throw new Error(`Unexpected source: ${media.src}`);
          }
          await media.play();
        }, `/assets/narration/${file}`);
        await page.waitForFunction(
          (selector) =>
            (document.querySelector<HTMLAudioElement>(selector)?.currentTime ?? 0) > 0.1,
          {},
          audio,
        );
        assert.equal(page.url(), workspaceUrl);
        return player;
      };

      await page.locator(`${transcript} a[href="/assets/narration/intro.mp3"]`).click();
      const intro = await expectAudio("Вступление", "intro.mp3");
      await page.click(`${dialog} button[aria-label="Закрыть аудиоплеер"]`);
      await page.waitForSelector(audio, { hidden: true });
      assert.equal(await intro.evaluate((element) => (element as HTMLAudioElement).paused), true);

      const replyLink = await page.waitForSelector(
        `${transcript} a[href="/assets/narration/reply%202.mp3"]`,
      );
      assert.ok(replyLink);
      await replyLink.focus();
      await page.keyboard.press("Enter");
      await expectAudio("Ответ", "reply%202.mp3");
      await page.keyboard.press("Escape");
      await page.waitForSelector(audio, { hidden: true });
      assert.equal(await replyLink.evaluate((element) => element === document.activeElement), true);

      await page.locator(`${transcript} a[href="/assets/narration/missing.mp3"]`).click();
      await page.waitForSelector(`${dialog} [role="alert"]`, { visible: true });
      assert.equal(await page.$(audio), null);
      assert.equal(page.url(), workspaceUrl);
    },
    {
      ...idleChat,
      messages: [
        {
          id: "generated-audio-links",
          role: "agent",
          text: "[Вступление](./assets/narration/intro.mp3) · [Ответ](./assets/narration/reply%202.mp3) · [Старая запись](./assets/narration/missing.mp3)",
        },
      ],
    },
  );

  const longAssetName = `${"0123456789abcdef".repeat(6)}.png`;
  await Promise.all([
    writeFile(join(folder, "assets", longAssetName), fixturePng),
    writeFile(join(folder, "assets", "sidebar.png"), fixturePng),
    writeFile(join(folder, "assets", "notes.md"), "Текст заметки о ролике"),
    Bun.write(
      join(folder, "assets", "sidebar.webm"),
      Bun.file(new URL("./fixtures/solid-color.webm", import.meta.url)),
    ),
  ]);
  const imageFromAnotherStudioPort = new URL("/assets/sidebar.png", origin);
  imageFromAnotherStudioPort.port = imageFromAnotherStudioPort.port === "3030" ? "3031" : "3030";
  await check(
    "Chat project image links open inside the studio",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      const workspaceUrl = page.url();
      const imageLink = `${transcript} a[href="${origin}/assets/sidebar.png"]`;
      await ctrlClickProjectFile(page, imageLink, "/assets/sidebar.png");
      const image = '[role="dialog"][data-open] img[alt="sidebar.png"]';
      for (const link of [imageLink, `${transcript} a[href="${imageFromAnotherStudioPort}"]`]) {
        await page.locator(link).click();
        await page.waitForFunction(
          (selector) => Boolean(document.querySelector<HTMLImageElement>(selector)?.naturalWidth),
          {},
          image,
        );
        assert.equal(page.url(), workspaceUrl);
        await page.keyboard.press("Escape");
        await page.waitForSelector(image, { hidden: true });
      }
    },
    {
      ...idleChat,
      messages: [
        {
          id: "project-image-link",
          role: "agent",
          text: `[Изображение](${origin}/assets/sidebar.png) · [Изображение из старой сессии](${imageFromAnotherStudioPort})`,
        },
      ],
    },
  );
  await check(
    "Project files open inside the studio and accept images across the panel",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      await page.locator(`${sidebar} button[aria-label="Файлы проекта"]`).click();
      const explorer = `${sidePanel} header button[aria-label="В Проводнике"]`;
      await page.waitForSelector(explorer, { visible: true });
      const longAsset = `${sidePanel} button[title="assets/${longAssetName}"]`;
      assert.ok(
        await page.$eval(longAsset, (row) => {
          const label = row.querySelector("span");
          const list = row.closest(".overflow-y-auto, .overflow-auto");
          return (
            label &&
            label.clientWidth > 0 &&
            label.scrollWidth > label.clientWidth &&
            getComputedStyle(label).textOverflow === "ellipsis" &&
            list?.clientWidth === list?.scrollWidth
          );
        }),
        "Long filenames should truncate without scrolling the list horizontally",
      );
      await page.hover(explorer);
      await page.waitForFunction(() =>
        [...document.querySelectorAll('[role="tooltip"]')].some(
          (tooltip) =>
            tooltip.textContent?.includes("Открыть папку варианта в Проводнике") &&
            tooltip.getBoundingClientRect().height > 0,
        ),
      );
      const explored = page.waitForResponse(
        (response) => response.url().endsWith("/explorer") && response.ok(),
      );
      await page.click(explorer);
      await explored;

      const tabs = (await page.browserContext().pages()).length;
      const fileDialog = '[data-slot="dialog-content"]:has(button[aria-label="Закрыть файл"])';
      const openFile = (name: string) =>
        page.locator(`${sidePanel} button[title="${name}"]`).click();
      const closeFile = async () => {
        await page.locator(`${fileDialog} button[aria-label="Закрыть файл"]`).click();
        await page.waitForSelector(fileDialog, { hidden: true });
      };
      await openFile("assets/sidebar.png");
      await page.waitForFunction(
        (selector) => Boolean(document.querySelector<HTMLImageElement>(selector)?.naturalWidth),
        {},
        `${fileDialog} img`,
      );
      await closeFile();
      await page.locator(`${sidePanel} button[aria-label="Папка assets/narration"]`).click();
      await openFile("assets/narration/intro.mp3");
      await page.waitForFunction(
        (selector) => (document.querySelector<HTMLAudioElement>(selector)?.duration ?? 0) > 0,
        {},
        `${fileDialog} audio`,
      );
      await closeFile();
      await openFile("assets/sidebar.webm");
      await page.waitForFunction(
        (selector) => Boolean(document.querySelector<HTMLVideoElement>(selector)?.videoWidth),
        {},
        `${fileDialog} video`,
      );
      await closeFile();
      await openFile("assets/notes.md");
      await page.waitForSelector(`${fileDialog} pre`);
      assert.match(
        await page.$eval(`${fileDialog} pre`, (element) => element.textContent ?? ""),
        /Текст заметки о ролике/,
      );
      await closeFile();
      await openFile("index.html");
      await page.waitForSelector(`${fileDialog} pre`);
      const source = await readFile(join(folder, "index.html"), "utf8");
      assert.ok(
        await page.$eval(
          `${fileDialog} pre`,
          (element, expected) => element.textContent === expected,
          source,
        ),
        "The file viewer displayed the compiled composition instead of the authored HTML",
      );
      await closeFile();
      assert.equal((await page.browserContext().pages()).length, tabs);

      await page.$eval(`${sidePanel} header`, (header) => {
        const transfer = new DataTransfer();
        transfer.items.add(
          new File([Uint8Array.of(137, 80, 78, 71)], "dropped.png", { type: "image/png" }),
        );
        header.dispatchEvent(
          new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: transfer }),
        );
        header.dispatchEvent(
          new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }),
        );
      });
      await page.waitForSelector(`${sidePanel} button[title="assets/dropped.png"]`, {
        visible: true,
      });
    },
  );

  await check(
    "Chat previews image attachments and shows context next to the model",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(loader, { hidden: true });
      const thumbnail = `${transcript} button[aria-label="Открыть изображение кадр 01.png"]`;
      await page.waitForFunction(
        (selector) => Boolean(document.querySelector<HTMLImageElement>(selector)?.naturalWidth),
        {},
        `${thumbnail} img`,
      );
      await page.locator(thumbnail).click();
      const image = '[role="dialog"] img[alt="кадр 01.png"]';
      await page.waitForSelector(image, { visible: true });
      await page.keyboard.press("Escape");
      await page.waitForSelector(image, { hidden: true });
      assert.match(
        await page.$eval(transcript, (element) => element.textContent ?? ""),
        /Вложения: старый.png/,
      );

      const meter = '[role="meter"][aria-label="Заполненность контекста"]';
      await page.waitForSelector(meter, { visible: true });
      const status = await page.$eval(meter, (element) => ({
        text: element.textContent,
        used: element.getAttribute("aria-valuenow"),
        limit: element.getAttribute("aria-valuemax"),
        group: element.parentElement?.textContent,
      }));
      assert.equal(status.text, "42%");
      assert.equal(status.used, "42000");
      assert.equal(status.limit, "100000");
      assert.match(status.group ?? "", /Тестовая модель/);

      const model = 'button[aria-label="Model"]';
      await page.locator(model).click();
      await page
        .locator(() =>
          Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
            (option) => option.textContent?.trim() === "Вторая тестовая модель",
          ),
        )
        .filter((option): option is HTMLElement => option instanceof HTMLElement)
        .click();
      await page.waitForFunction(
        (selector) =>
          document.querySelector(selector)?.textContent?.trim() === "Вторая тестовая модель",
        {},
        model,
      );
      assert.equal(await page.$(meter), null, "The previous model's context should be hidden");

      const sending = page.waitForRequest(
        (request) =>
          request.method() === "POST" &&
          new URL(request.url()).pathname.endsWith("/chat/codex/send"),
      );
      await page
        .locator('[aria-label="Сообщение агенту"][contenteditable]')
        .fill("Следующий запрос");
      await page.locator('button[aria-label="Отправить"]').click();
      const request = await sending;
      assert.equal(
        JSON.parse((await request.fetchPostData()) ?? "{}").model,
        "fixture-alternative",
      );
    },
    {
      ...idleChat,
      contextUsage: { totalTokens: 42000, maxTokens: 100000, model: "fixture-model" },
      messages: [
        {
          id: "legacy-image",
          role: "author",
          text: "Старый кадр",
          attachmentNames: ["старый.png"],
        },
        {
          id: "image",
          role: "author",
          text: "Новый кадр",
          attachments: [{ name: "кадр 01.png", imageId: chatImageFixture }],
        },
      ],
    },
  );

  const delayedLongChatPreview = holdRequest();
  await check(
    "Long chat scrolls and opens grouped calls and a fullscreen table",
    async (page) => {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      const groups = `${transcript} [data-tool-run]`;
      const card = '[data-slot="tool-call"]';
      try {
        await page.waitForFunction(
          (selector) => document.querySelectorAll(selector).length === 20,
          {},
          groups,
        );
        assert.equal(await page.$(play), null, "The preview response is still held");
      } finally {
        delayedLongChatPreview.release();
      }
      await page.waitForSelector(play, { visible: true });
      await page.waitForSelector(loader, { hidden: true });
      await page.locator(play).click();
      await page.waitForFunction(
        (selector) => {
          const player = document.querySelector(selector) as
            (HTMLElement & { currentTime: number }) | null;
          return (player?.currentTime ?? 0) > 0;
        },
        {},
        `${preview} hyperframes-player:not([inert])`,
      );
      await page.locator(`${preview} button[aria-label="Пауза"]`).click();
      assert.equal((await page.$$(card)).length, 0, "Collapsed runs mounted individual tool cards");
      const content = await page.waitForSelector(transcript);
      assert.ok(content, "Conversation is missing");
      await content.evaluate((element) => {
        const scroll = element.parentElement!;
        scroll.scrollTop = scroll.scrollHeight;
      });
      const before = await content.evaluate((element) => {
        const scroll = element.parentElement!;
        const { x, y, width, height } = scroll.getBoundingClientRect();
        return { top: scroll.scrollTop, x: x + width / 2, y: y + height / 2 };
      });
      assert.ok(before.top > 1000, "Test transcript did not overflow");
      await page.mouse.move(before.x, before.y);
      await page.mouse.wheel({ deltaY: -560 });
      await page.waitForFunction(
        (selector, top) =>
          (document.querySelector(selector)?.parentElement?.scrollTop ?? top) < top - 250,
        {},
        transcript,
        before.top,
      );
      const lastGroup = (await page.$$(`${groups} > button`)).at(-1);
      assert.ok(lastGroup, "Missing group summary");
      assert.match(await lastGroup.evaluate((element) => element.innerText), /12/);
      await lastGroup.click();
      await page.waitForFunction(
        (selector) => document.querySelectorAll(selector).length === 12,
        {},
        card,
      );
      await page.click(`${card}[data-state="failed"] > button`);
      await page.waitForFunction(
        (selector) =>
          document.querySelector(selector)?.textContent?.includes("Ошибка проверки рендера"),
        {},
        `${card}[data-state="failed"]`,
      );
      await lastGroup.click();
      await page.waitForSelector(card, { hidden: true });

      const expand = (
        await page.$$('[data-streamdown="table-wrapper"] button[title*="ullscreen"]')
      ).at(-1);
      assert.ok(expand, "Table fullscreen control is missing");
      await expand.click();
      const table = await page.waitForSelector(fullscreenTable, { visible: true });
      assert.ok(table);
      const surface = await table.evaluate((element) => {
        const { width, height } = element.getBoundingClientRect();
        return {
          fillsViewport: width === innerWidth && height === innerHeight,
          background: getComputedStyle(element.firstElementChild!).backgroundColor,
          rows: element.querySelectorAll("tbody tr").length,
        };
      });
      assert.equal(surface.fillsViewport, true);
      assert.notEqual(
        surface.background,
        "rgba(0, 0, 0, 0)",
        "Expanded table has a transparent surface",
      );
      assert.equal(surface.rows, 2);
      await page.waitForFunction(
        (selector) => Number(getComputedStyle(document.querySelector(selector)!).opacity) === 1,
        {},
        backdrop,
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector(fullscreenTable, { hidden: true });
    },
    historyFixture(),
    { open: Promise.resolve(), preview: delayedLongChatPreview.wait },
  );
}

function silentMp3(frames: number) {
  const frameSize = 417;
  const sample = new Uint8Array(frameSize * frames);
  for (let frame = 0; frame < frames; frame++) {
    sample.set([0xff, 0xfb, 0x90, 0x00], frame * frameSize);
  }
  return sample;
}

export function historyFixture(): typeof idleChat {
  const table =
    "| Голос | Длительность | Путь |\n| --- | ---: | --- |\n| eve | 3,24 с | assets/eve.mp3 |\n| ara | 3,24 с | assets/ara.mp3 |";
  const messages: ChatState["messages"] = [];
  for (let turn = 0; turn < 20; turn++) {
    messages.push({ id: `prompt-${turn}`, role: "author", text: `Собери сцену ${turn + 1}.` });
    for (let call = 0; call < 12; call++) {
      const failed = call === 2;
      messages.push({
        id: `tool-${turn}-${call}`,
        kind: "tool",
        name: call % 2 ? "CodexCommand" : "CodexFileChange",
        input: { file: "index.html" },
        status: failed ? "failed" : "settled",
        result: { text: failed ? "Ошибка проверки рендера" : "Готово", isError: failed },
      });
    }
    messages.push({ id: `answer-${turn}`, role: "agent", text: `Озвучка готова.\n\n${table}` });
  }
  return { ...idleChat, messages };
}
