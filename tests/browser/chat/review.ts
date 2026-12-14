import assert from "node:assert/strict";
import { chatFixture } from "../../../apps/server/test/agent-chat-fixture";
import { publishCard } from "../../../apps/server/test/interactive-card-fixture";
import { reviewExample } from "../../../packages/interactive-chat/src/examples/review";
import type { Studio } from "../fixtures/studio";

export async function checkChatReview(studio: Studio) {
  const fixture = await chatFixture();
  const surface = '[data-surface-id="review"]';
  const chat = `/projects/${fixture.projectId}/chat/codex`;
  let requests = 0;
  let received = "";
  try {
    fixture.onNextTurn(async ({ workspace, prompt }) => {
      const publication = await publishCard(workspace, prompt, reviewExample);
      assert.equal(publication.status, 0, publication.output);
      fixture.onNextTurn(async ({ prompt: followup, emit }) => {
        received = followup;
        emit({
          type: "assistant_message",
          uuid: "review-reply",
          message: { content: "Review received" },
        });
      });
    });
    await studio.check(
      "Review selected suggestions and send only approved edits",
      async (page) => {
        await page.goto(studio.origin, { waitUntil: "domcontentloaded" });
        await page.waitForSelector('[data-studio-loading="true"]', { hidden: true });
        await page.locator('[contenteditable][role="textbox"]').click();
        await page.keyboard.type("Review the video");
        await page.locator('button[aria-label="Отправить"]').click();
        await page.waitForSelector(`${surface} [role="checkbox"]`);
        assert.equal(
          await page.$eval(
            `${surface} button[data-agent-confirm]`,
            (button) => (button as HTMLButtonElement).disabled,
          ),
          true,
        );
        await page.click(`${surface} [data-slot="accordion-trigger"]`);
        await page.waitForFunction(
          (selector) => document.querySelector(selector)?.textContent?.includes("Shorten"),
          {},
          surface,
        );
        const boxes = await page.$$(`${surface} [role="checkbox"]`);
        assert.equal(boxes.length, 3);
        await boxes[0]!.focus();
        await page.keyboard.press("Space");
        await boxes[1]!.click();
        await boxes[2]!.click();
        await boxes[0]!.click();
        await page.waitForFunction(
          (selector) => {
            const card = document.querySelector(selector);
            const preview =
              card?.querySelector("[data-agent-confirm]")?.getAttribute("data-agent-confirm") ?? "";
            return (
              preview.includes("Clarify the ending") &&
              preview.includes("Increase title contrast") &&
              !preview.includes("Shorten the opening")
            );
          },
          {},
          surface,
        );
        assert.equal(requests, 0);
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForSelector('[data-studio-loading="true"]', { hidden: true });
        await page.waitForFunction(
          (selector) => {
            const card = document.querySelector(selector);
            const boxes = [...(card?.querySelectorAll('[role="checkbox"]') ?? [])];
            return (
              boxes.length === 3 &&
              boxes[0]?.getAttribute("aria-checked") === "false" &&
              boxes[1]?.getAttribute("aria-checked") === "true" &&
              boxes[2]?.getAttribute("aria-checked") === "true"
            );
          },
          {},
          surface,
        );
        await page.waitForFunction(
          (selector) => {
            const button = document.querySelector<HTMLButtonElement>(
              `${selector} button[data-agent-confirm]`,
            );
            return (
              button &&
              !button.disabled &&
              button.dataset.agentConfirm?.includes("Clarify the ending")
            );
          },
          {},
          surface,
        );
        await page.locator(`${surface} button[data-agent-confirm]`).click();
        await page.waitForFunction(() => document.body.textContent?.includes("Review received"));
        assert.equal(requests, 1);
        assert.match(received, /Clarify the ending \(second\)/);
        assert.match(received, /Increase title contrast \(third\)/);
        assert.doesNotMatch(received, /Shorten the opening/);
      },
      {
        freshFolder: fixture.folder,
        restoreFolder: true,
        chatForPath: async (path, request) => {
          if (!path.startsWith(chat)) return;
          const method = request.method();
          if (method === "POST" && path === `${chat}/interactive`) requests++;
          return fixture.fetch(path + new URL(request.url()).search, {
            method,
            body: method === "POST" ? await request.fetchPostData() : undefined,
            headers: { "Content-Type": "application/json" },
          });
        },
      },
    );
  } finally {
    await fixture.close();
  }
}
