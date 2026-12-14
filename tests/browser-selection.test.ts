import { expect, test } from "bun:test";
import { browserSelection } from "./browser/selection";

const groups = ["chat/commands", "chat/workspace", "editor/workspace"];

test("browser group filters match category prefixes and exact group names", () => {
  expect(groups.filter(browserSelection([], groups).includesGroup)).toEqual(groups);
  expect(groups.filter(browserSelection(["--group", "chat"], groups).includesGroup)).toEqual(
    groups.slice(0, 2),
  );
  expect(
    groups.filter(browserSelection(["--group", "chat/workspace"], groups).includesGroup),
  ).toEqual(["chat/workspace"]);
  expect(() => browserSelection(["--group", "cha"], groups)).toThrow("Неизвестная группа");
});

test("browser title filters skip the scenario body and report zero matches", async () => {
  const selection = browserSelection(["--match", "  FULLSCREEN  "], groups);
  await selection.run("Chat commands", async () => {
    throw new Error("Unselected scenario executed");
  });
  expect(() => selection.assertRan()).toThrow("Ни один браузерный сценарий");
  let ran = false;
  await selection.run("Fullscreen chat", async () => {
    ran = true;
  });
  expect(ran).toBe(true);
  expect(() => selection.assertRan()).not.toThrow();
});
