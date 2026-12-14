import { expect, test } from "bun:test";
import { join } from "node:path";
import { chatFixture } from "./agent-chat-fixture";
import { publishCard } from "./interactive-card-fixture";
import { storyboardCard, storyboardComposition } from "./storyboard-fixture";

test("a storyboard reply accepts only offered scene IDs and reaches the originating Codex session", async () => {
  const fixture = await chatFixture(undefined, storyboardComposition);
  const route = `/projects/${fixture.projectId}/chat/codex/interactive`;
  const composition = Bun.file(join(fixture.folder, "index.html"));
  const original = await composition.text();
  let origin: [string, number] | undefined;
  try {
    await fixture.send(
      "Покажи две сцены раскадровки",
      async ({ workspace, prompt, sessionId, conversation }) => {
        origin = [sessionId, conversation];
        const invalid = await publishCard(
          workspace,
          prompt,
          storyboardCard.replaceAll("second-opening", "missing"),
        );
        expect(invalid.status).toBe(1);
        expect(invalid.output).toContain("missing");
        const published = await publishCard(workspace, prompt, storyboardCard);
        expect(published).toMatchObject({ status: 0 });
      },
    );
    const chat = await fixture.waitForIdle();
    const card = chat.messages.find(
      (entry) => "interactive" in entry && entry.interactive?.surfaceId === "storyboard",
    );
    expect(card).toBeDefined();

    const answer = {
      messageId: card!.id,
      action: "send_remark",
      values: { sceneId: "second-opening", comment: "Задержи заголовок." },
    };
    await expect(
      fixture.request(route, { ...answer, values: { ...answer.values, sceneId: "unoffered" } }),
    ).rejects.toThrow("422");
    await expect(
      fixture.request(route, { ...answer, values: { ...answer.values, comment: " " } }),
    ).rejects.toThrow("422");
    expect(await fixture.chat()).toEqual(chat);
    expect(await composition.text()).toBe(original);

    const deliveries: Array<[string, number]> = [];
    fixture.onNextTurn(async ({ prompt, sessionId, conversation }) => {
      expect(prompt).toContain(
        "Учти замечание к сцене.\nСцена: 2. Заставка (second-opening)\nЗамечание: Задержи заголовок.",
      );
      deliveries.push([sessionId, conversation]);
    });
    await fixture.request(route, answer);
    await fixture.waitForIdle();
    expect(origin).toBeDefined();
    expect(deliveries).toEqual([origin!]);
    expect(await composition.text()).toBe(original);
    await expect(fixture.request(route, answer)).rejects.toThrow("422");
  } finally {
    await fixture.close();
  }
}, 15_000);
