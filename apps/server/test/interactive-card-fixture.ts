import { animationExample } from "@bestgen/interactive-chat/examples/animation";
import { join } from "node:path";

export const interactiveCard = `<a2ui>
surface("concepts")
$/choice = ""
$/comment = ""
root = Card(child=Column(children=[
  Text(text="Выберите оформление", variant="heading"),
  RadioGroup(label="Концепция", options=[
    {label: "Атлас", value: "ink"},
    {label: "Карта", value: "map"}
  ], value=$/choice),
  TextArea(label="Пожелание", value=$/comment),
  Button(label="Отправить", action=Event("submit", {choice: $/choice, comment: $/comment}, userMessage="Продолжи с выбранной концепцией."))
]))
</a2ui>`;

export async function publishCard(workspace: string, prompt: string, source = interactiveCard) {
  const helper = /["'](\.bestgen-ui-[a-f0-9-]+\/publish\.mjs)["']/.exec(prompt)?.[1];
  if (!helper) throw new Error("Prompt does not advertise an interactive message command.");
  const input = join(workspace, helper, "..", "card.txt");
  await Bun.write(input, source);
  const child = Bun.spawn([process.execPath, helper, input], {
    cwd: workspace,
    stdout: "pipe",
    stderr: "pipe",
    timeout: 5000,
  });
  const [status, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { status, output: stdout + stderr };
}

export function publishAnimationCard(workspace: string, prompt: string) {
  return publishCard(workspace, prompt, animationExample);
}

export const animationComposition = `<!doctype html><html lang="ru"><body>
<main data-composition-id="main" data-start="0" data-duration="4" data-width="1920" data-height="1080" data-no-timeline>
  <section id="intro" data-hf-id="intro" class="clip" data-bestgen-scene="Вступление" data-start="0" data-duration="2" data-track-index="0"><h1>Вступление</h1></section>
  <section id="outro" data-hf-id="outro" class="clip" data-bestgen-scene="Заключение" data-start="2" data-duration="2" data-track-index="0"><h1>Заключение</h1></section>
</main></body></html>`;
