import {
  A2uiGenerator,
  CatalogConfig,
  DirectJsonFormatFactory,
  ExpressFormatFactory,
  SkillGenerator,
} from "@a2ui/agent";
import { catalog } from "./catalog";

export type Format = "express" | "direct";
const formats = {
  express: new ExpressFormatFactory({
    version: "1.0",
    allowedMessages: ["createSurface", "updateComponents", "updateDataModel"],
  }),
  direct: new DirectJsonFormatFactory(),
};
const generator = new A2uiGenerator([new CatalogConfig(catalog)]);
const capabilities = { "1.0": { supportedCatalogIds: [catalog.id] } };

export function catalogHelp(format: Format) {
  return new SkillGenerator(formats[format].createFormat([catalog]))
    .generateSkill({ name: `bestgen-concepts-${format}` })
    .toMarkdown();
}

export function publisher(format: Format) {
  const processor = generator.createProcessor(capabilities, formats[format]);
  const state = processor.createState();
  return (source: string) => {
    const messages = processor
      .parseResponse(source, { state })
      .flatMap((part) => (part.type === "a2ui" ? part.a2ui : []));
    if (!messages.length) throw new Error("Missing A2UI message");
    return messages;
  };
}
