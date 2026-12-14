import { expect, test } from "bun:test";
import { MessageProcessor } from "@a2ui/web_core";
import { catalog } from "./catalog";
import { publisher } from "./protocol";

test("the server validates published updates and keeps the accepted card usable after a failed update", () => {
  const publish = publisher("express");
  const initial = '<a2ui>\nsurface("concepts")\nroot = Text(text="Three designs")\n</a2ui>';
  const change =
    '<a2ui>\nsurface("concepts", update=true)\nroot = Text(text="Choice received")\n</a2ui>';
  const renderer = new MessageProcessor([catalog]);
  renderer.processMessages(publish(initial));
  expect(renderer.model.surfacesMap.has("concepts")).toBe(true);
  expect(() => publish(change.replace("Text", "Unknown"))).toThrow();
  expect(publish(change)).toEqual([
    {
      version: "1.0",
      updateComponents: {
        surfaceId: "concepts",
        components: [{ id: "root", component: "Text", text: "Choice received" }],
      },
    },
  ]);
});
