import { ExpressFormatFactory } from "@a2ui/agent";
import { Catalog } from "@a2ui/web_core";
import type { AgentToRendererMessage, AnyComponent } from "@a2ui/web_core/v1_0";
import { catalog, components } from "@bestgen/interactive-chat/catalog";

export const expressFormat = new ExpressFormatFactory({
  version: "1.0",
  allowedMessages: ["createSurface", "updateComponents", "updateDataModel"],
});

const promptCardSchema = components.Column.schema.extend({
  title: components.Text.schema.shape.text.describe("Heading above the controls"),
});
const choiceFieldsSchema = components.RadioGroup.schema.omit({ value: true }).extend({
  commentLabel: components.TextArea.schema.shape.label,
});

export const authoringCatalog = new Catalog(
  catalog.id,
  catalog.protocolVersion,
  [
    ...catalog.components.values(),
    { name: "PromptCard", schema: promptCardSchema },
    { name: "ChoiceFields", schema: choiceFieldsSchema },
  ],
  [...catalog.functions.values()],
);

const privateIdPrefix = "__bestgen_macro_";

function expand(nodes: AnyComponent[]) {
  return nodes.flatMap(({ id, component, ...props }): AnyComponent[] => {
    if (id.startsWith(privateIdPrefix))
      throw new Error(
        `Идентификаторы с префиксом ${privateIdPrefix} зарезервированы для макросов.`,
      );
    switch (component) {
      case "PromptCard": {
        const { title, children } = promptCardSchema.parse(props);
        const heading = `${privateIdPrefix}heading_${id}`;
        const body = `${privateIdPrefix}body_${id}`;
        return [
          { id, component: "Card", child: body },
          { id: body, component: "Column", children: [heading, ...children] },
          { id: heading, component: "Text", text: title, variant: "heading" },
        ];
      }
      case "ChoiceFields": {
        const { label, options, commentLabel } = choiceFieldsSchema.parse(props);
        const choice = `${privateIdPrefix}choice_${id}`;
        const comment = `${privateIdPrefix}comment_${id}`;
        return [
          { id, component: "Column", children: [choice, comment] },
          { id: choice, component: "RadioGroup", label, options, value: { "@path": "/choice" } },
          {
            id: comment,
            component: "TextArea",
            label: commentLabel,
            value: { "@path": "/comment" },
          },
        ];
      }
      default:
        return [{ id, component, ...props }];
    }
  });
}

export function expandMacros(messages: AgentToRendererMessage[]): AgentToRendererMessage[] {
  return messages.map((message) => {
    if ("createSurface" in message) {
      const { createSurface } = message;
      return {
        ...message,
        createSurface: { ...createSurface, components: expand(createSurface.components ?? []) },
      };
    }
    if ("updateComponents" in message) {
      const { updateComponents } = message;
      return {
        ...message,
        updateComponents: { ...updateComponents, components: expand(updateComponents.components) },
      };
    }
    return message;
  });
}
