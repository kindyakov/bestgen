import { parseArgs } from "node:util";

export function browserSelection(args: string[], groups: readonly string[]) {
  const { values } = parseArgs({
    args,
    options: {
      group: { type: "string" },
      match: { type: "string" },
      help: { type: "boolean" },
    },
  });
  const belongs = (name: string) =>
    values.group === undefined || name === values.group || name.startsWith(`${values.group}/`);
  if (!groups.some(belongs))
    throw new Error(`Неизвестная группа «${values.group}». Доступны ${groups.join(", ")}`);
  const match = values.match?.trim().toLowerCase();
  if (match === "") throw new Error("Укажите часть названия сценария для --match.");
  let count = 0;
  return {
    help: values.help,
    includesGroup: belongs,
    async run(name: string, action: () => Promise<void>) {
      if (match !== undefined && !name.toLowerCase().includes(match)) return;
      try {
        await action();
      } catch (cause) {
        throw new Error(`${name} failed`, { cause });
      }
      count++;
      process.stdout.write(`PASS ${name}\n`);
    },
    assertRan() {
      if (!count) throw new Error("Ни один браузерный сценарий не подошёл под фильтр.");
    },
  };
}

export type RunBrowserScenario = ReturnType<typeof browserSelection>["run"];
