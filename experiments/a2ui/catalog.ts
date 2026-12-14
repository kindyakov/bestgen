import { Catalog } from "@a2ui/web_core";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";

const names = ["Column", "Card", "Text", "ChoicePicker", "TextField", "Button"];
export const catalog = new Catalog(
  "https://bestgen.local/a2ui/concepts/v1",
  "1.0",
  names.map((name) => {
    const component = basicCatalog.components.get(name);
    if (!component) throw new Error(`The A2UI basic catalog does not have ${name}`);
    return component;
  }),
  [],
);
