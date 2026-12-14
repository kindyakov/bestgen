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
