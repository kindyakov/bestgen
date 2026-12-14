import type { DefaultTreeAdapterTypes } from "parse5";
export function applyHtmlChanges(
  html: string,
  changes: { start: number; end: number; text: string }[],
) {
  return changes
    .sort((left, right) => right.start - left.start)
    .reduce(
      (result, change) => result.slice(0, change.start) + change.text + result.slice(change.end),
      html,
    );
}

type Node = DefaultTreeAdapterTypes.Node;
export type Element = DefaultTreeAdapterTypes.Element;

export function* htmlElements(node: Node): Generator<Element> {
  if ("attrs" in node) yield node;
  if ("childNodes" in node) {
    for (const child of node.childNodes) yield* htmlElements(child);
  }
}

export function find(node: Node, test: (element: Element) => boolean): Element | undefined {
  for (const element of htmlElements(node)) {
    if (test(element)) return element;
  }
}

export function attribute(element: Element, name: string) {
  return element.attrs.find((attribute) => attribute.name === name)?.value;
}
