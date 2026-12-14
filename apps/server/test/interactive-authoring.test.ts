import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { surfaceComponents } from "@bestgen/interactive-chat/message";
import { compileSurface } from "../src/features/agent-turns/interactive/publication/compile-surface";
import { uiAuthoringHelp } from "../src/features/agent-turns/interactive/authoring/authoring-help";
import { chatFixture } from "./agent-chat-fixture";
import { animationComposition } from "./interactive-card-fixture";
import { interactiveCard } from "./interactive-card-fixture";

test("the compiler and generated help expose Button and Card appearance", () => {
  const source = interactiveCard
    .replace(
      "Card(child=",
      'Card(color="#123456", size="small", padding="large", radius="none", child=',
    )
    .replace(
      "Button(label=",
      'Button(color="accent", size="large", padding="small", radius="large", label=',
    );
  const nodes = surfaceComponents(compileSurface(source).messages);
  expect(nodes).toContainEqual(
    expect.objectContaining({
      component: "Card",
      color: "#123456",
      size: "small",
      padding: "large",
      radius: "none",
    }),
  );
  expect(nodes).toContainEqual(
    expect.objectContaining({
      component: "Button",
      color: "accent",
      size: "large",
      padding: "small",
      radius: "large",
    }),
  );
  expect(() => compileSurface(source.replace("#123456", "url(example.org)"))).toThrow();
  for (const component of ["Button", "Card"]) {
    const help = uiAuthoringHelp(JSON.stringify(["--catalog", component]));
    for (const field of ["color", "size", "padding", "radius"]) expect(help).toContain(field);
  }
});

test("Express macros render catalog components and preserve literal text and answer bindings", () => {
  const title = 'Тест с "кавычками", </a2ui> и ChoiceFields(';
  const source = `<a2ui>
surface("macros")
$/choice = ""
$/comment = ""
root = PromptCard(title=${JSON.stringify(title)}, children=[
  ChoiceFields(label="Концепция", options=[
    {label: "Атлас", value: "atlas"}, {label: "Карта", value: "map"}
  ], commentLabel="Пожелание"),
  Text(id="status", text="Первый показ"),
  Button(label="Отправить", action=Event("submit", {choice: $/choice, comment: $/comment}, userMessage="Продолжи с выбранной концепцией."))
])
</a2ui>`;
  const card = compileSurface(source);
  expect(() => compileSurface(source.replace(JSON.stringify(title), "123"))).toThrow();
  expect(() =>
    compileSurface(source.replace('id="status"', 'id="__bestgen_macro_heading_root"')),
  ).toThrow("зарезервированы");
  const nodes = surfaceComponents(card.messages);
  expect(nodes.map(({ component }) => component)).toEqual(
    expect.arrayContaining(["Card", "Column", "Text", "RadioGroup", "TextArea", "Button"]),
  );
  expect(nodes.map(({ component }) => component)).not.toContain("PromptCard");
  expect(nodes.map(({ component }) => component)).not.toContain("ChoiceFields");
  expect(nodes).toContainEqual(expect.objectContaining({ component: "Text", text: title }));
  expect(nodes).toContainEqual(
    expect.objectContaining({ component: "RadioGroup", value: { "@path": "/choice" } }),
  );
  const updated = compileSurface(
    `<a2ui>
surface("macros", update=true)
status = Text(text="Обновлённый показ")
</a2ui>`,
    [card],
  );
  expect(surfaceComponents(updated.messages)).toContainEqual(
    expect.objectContaining({ component: "Text", text: "Обновлённый показ" }),
  );
});

test("Codex can request targeted help, compile the five examples and publish a card", async () => {
  const prefix = "bestgen-ui-" + "x".repeat(Math.max(0, 100 - tmpdir().length));
  const fixture = await chatFixture(undefined, animationComposition, prefix);
  try {
    await fixture.send("Покажи раскадровку.", async ({ workspace, prompt }) => {
      const helper = /["'](\.bestgen-ui-[a-f0-9-]+\/publish\.mjs)["']/.exec(prompt)?.[1];
      if (!helper) throw new Error("No local Bestgen UI command in the Codex turn.");
      const skill = helper.replace("publish.mjs", "SKILL.md");
      if (process.platform === "win32") {
        const request = join(workspace, helper, "..", `${crypto.randomUUID()}.tmp`);
        expect(request.length).toBeGreaterThan(260);
      }
      expect(prompt).toContain(skill);
      expect(prompt).not.toContain("ChildList");
      const run = async (...args: string[]) => {
        const child = Bun.spawn([process.execPath, helper, ...args], {
          cwd: workspace,
          stdout: "pipe",
          stderr: "pipe",
          timeout: 5000,
        });
        const [code, output, error] = await Promise.all([
          child.exited,
          new Response(child.stdout).text(),
          new Response(child.stderr).text(),
        ]);
        return { code, output, error };
      };
      expect(await run("--help")).toMatchObject({
        code: 0,
        output: expect.stringContaining("--example storyboard"),
      });
      const { code, output } = await run("--catalog", "RadioGroup");
      expect(code).toBe(0);
      expect(output).toContain("options");
      expect(output).toContain("RadioGroup");
      expect(output).not.toContain("ScenePreview");
      expect(await run("--catalog", "Unknown")).toMatchObject({
        code: 1,
        error: expect.stringContaining("Unknown"),
      });
      expect(await run("--syntax")).toMatchObject({
        code: 0,
        output: expect.stringContaining("A2UI Express"),
      });
      const components = await run("--components");
      expect(components.code).toBe(0);
      expect(components.output.split(/\r?\n/)).toContain("PromptCard");
      const examples = ["style", "animation", "voice", "review", "storyboard"];
      const index = await run("--examples");
      expect(index.code).toBe(0);
      for (const name of examples) {
        expect(index.output).toContain(name);
        const example = await run("--example", name);
        expect(example.code).toBe(0);
        expect(example.output).toContain("<a2ui>");
        expect(compileSurface(example.output).messages.length).toBeGreaterThan(0);
      }
      const review = await run("--example", "review");
      const sourceFile = skill.replace("SKILL.md", "review.a2ui");
      await writeFile(join(workspace, sourceFile), review.output);
      const publication = await run(sourceFile);
      expect(publication.code).toBe(0);
      expect(publication.output).toContain("Карточка опубликована: review");
    });
    const conversation = await fixture.waitForIdle();
    const published = conversation.messages.find((entry) => "interactive" in entry);
    if (!published) throw new Error(JSON.stringify(conversation));
    expect(published).toMatchObject({
      interactive: { surfaceId: "review" },
    });
  } finally {
    await fixture.close();
  }
}, 25_000);
