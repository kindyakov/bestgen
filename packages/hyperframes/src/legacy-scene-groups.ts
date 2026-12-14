import { attribute, htmlElements, type Element } from "./html-source";

// Projects already contain a copy of the template. Match known source signatures, never timing.
const posters = [
  ["Bold Signal", "chapter nav card"],
  ["Light Leak Cinema", "reel film-title"],
  ["Glitch Title", "status glitch-title footer"],
  ["frame-liquid-bg-hero", "liquid-background liquid-header liquid-hero liquid-footer"],
  ["frame-data-chart-nyt", "chart-heading chart-visual chart-source"],
  ["frame-swiss-grid", "grid-header grid-intro grid-stat grid-footer"],
  ["frame-bold-poster", "top number headline note footer"],
  ["vfx-text-cursor", "header beam content footer"],
  ["frame-logo-outro", "outro-ribbon outro-content outro-footer"],
] as const;

export function legacySceneGroups(html: string, root: Element) {
  const groups = new Map<Element, string>();
  const nodes = Array.from(htmlElements(root));
  const taken = new Set(nodes.map((e) => attribute(e, "data-bestgen-group")));
  const unmarked = (e: Element) =>
    attribute(e, "data-bestgen-group") === undefined &&
    attribute(e, "data-bestgen-scene") === undefined;
  const credit = html.match(/<!-- Adapted from nexu-io\/html-video[^\n]+/)?.[0];
  const poster = posters.find(([signature]) => credit?.includes(signature));
  if (poster && !taken.has("poster")) {
    const parts = poster[1]
      .split(" ")
      .map((id) =>
        nodes.filter(
          (e) =>
            unmarked(e) &&
            attribute(e, "id") === id &&
            attribute(e, "class")?.split(/\s+/).includes("clip") &&
            attribute(e, "data-start") !== undefined,
        ),
      );
    if (parts.every((matches) => matches.length === 1))
      for (const element of parts.flat()) groups.set(element, "poster");
  } else if (
    !taken.has("starter-1") &&
    !taken.has("starter-2") &&
    html.includes("<title>Начальная композиция</title>")
  ) {
    const content = nodes.find((e) => e.parentNode === root && attribute(e, "class") === "content");
    const paragraphs = nodes.filter(
      (e) =>
        content &&
        e.parentNode === content &&
        unmarked(e) &&
        e.tagName === "p" &&
        attribute(e, "class") === "clip" &&
        !attribute(e, "id"),
    );
    if (paragraphs.length === 2)
      paragraphs.forEach((element, i) => groups.set(element, "starter-" + (i + 1)));
  }
  return groups;
}
