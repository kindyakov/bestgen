import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";
import { browserExecutable } from "../../scripts/browser-executable";

const origin = "http://127.0.0.1:" + (process.env.BESTGEN_STUDIO_PORT ?? "13030");
const a2ui = "http://127.0.0.1:" + (process.env.BESTGEN_A2UI_PORT ?? "14313");
const browser = await puppeteer.launch({ executablePath: await browserExecutable() });
try {
  const page = await browser.newPage();
  const output = Bun.argv[2];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.setViewport({ width: 1440, height: 900 });
  const resume = Bun.argv[3];
  const url = origin + "/a2ui-experiment" + (resume ? "?trial=" + encodeURIComponent(resume) : "");
  const result = await page.goto(url);
  assert.equal(result?.status(), 200);
  const started = Date.now();
  let first;
  if (resume) {
    first = await (await fetch(a2ui + "/" + resume)).json();
  } else {
    const initial = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().startsWith(a2ui) &&
        response.url().endsWith("/start"),
      { timeout: 125_000 },
    );
    await page.locator("aria/Получить концепции от Codex").click();
    await page.locator("aria/Поставить уточнение в очередь").click();
    await page.waitForFunction(() =>
      document
        .querySelector('aside[aria-label="Эксперимент A2UI"]')
        ?.textContent?.includes("QUEUE-SENT"),
    );
    await page.locator("aria/Отменить").click();
    await page.waitForFunction(
      () =>
        !document
          .querySelector('aside[aria-label="Эксперимент A2UI"]')
          ?.textContent?.includes("QUEUE-SENT"),
    );
    const response = await initial;
    first = await response.json();
    console.log(
      JSON.stringify({ trial: response.url().split("/").at(-2), publications: first.attempts }),
    );
  }
  assert.ok(first.messages?.length, JSON.stringify(first));
  assert.ok(first.sessionId && first.threadId);
  const firstMs = resume ? undefined : Date.now() - started;
  await page.waitForFunction(
    () =>
      document.querySelectorAll("a2ui-choicepicker :is(input[type=radio], button)").length === 3,
  );
  const picker = first.messages
    .flatMap(
      (
        message: Record<
          string,
          { components?: { component: string; options?: { value: string }[] }[] }
        >,
      ) => (message.createSurface ?? message.updateComponents)?.components ?? [],
    )
    .find(({ component }: { component: string }) => component === "ChoicePicker");
  const choiceIndex =
    picker?.options?.findIndex(({ value }: { value: string }) => value === "ink") ?? -1;
  assert.ok(choiceIndex >= 0);
  const choices = await page.$$("a2ui-choicepicker :is(input[type=radio], button)");
  await choices[choiceIndex].click();
  await page.locator("a2ui-basic-textfield :is(textarea,input)").fill("Добавьте крупные подписи.");
  if (output) await page.screenshot({ path: `${output}-before.png` });

  const submitted = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().startsWith(a2ui) &&
      response.url().endsWith("/reply"),
    { timeout: 125_000 },
  );
  await page.locator("a2ui-basic-button button").click();
  const replyResponse = await submitted;
  const reply = await replyResponse.json();
  assert.equal(replyResponse.status(), 200, JSON.stringify(reply));
  assert.equal(reply.sessionId, first.sessionId);
  assert.equal(reply.threadId, first.threadId);
  assert.ok(reply.messages.length > first.messages.length, JSON.stringify(reply.attempts));
  const final = reply.chat.messages
    .filter(({ role }: { role?: string }) => role === "agent")
    .at(-1)?.text;
  assert.match(final, /ink/);
  assert.match(final, /Добавьте крупные подписи\./);
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll("a2ui-basic-text")).some((node) =>
      ((node.shadowRoot?.textContent ?? "") + node.textContent).includes(
        "Добавьте крупные подписи",
      ),
    ),
  );
  if (output) await page.screenshot({ path: `${output}-after.png` });
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      mode: "express",
      id: replyResponse.url().split("/").at(-2),
      firstMs,
      milliseconds: Date.now() - started,
      resumed: Boolean(resume),
      firstSession: first.sessionId,
      firstThread: first.threadId,
      firstUsage: first.usage,
      replySession: reply.sessionId,
      replyThread: reply.threadId,
      usage: reply.usage,
      publications: reply.attempts,
      messages: reply.messages.length,
      final,
      model: reply.model,
      effort: reply.reasoningEffort,
    }),
  );
} finally {
  await browser.close();
}
