import assert from "node:assert/strict";

export const clayCuts = [
  { name: "snapped", cut: 169 / 24 + 0.00002, firstIncoming: 169 },
  { name: "fractional", cut: 169.25 / 24, firstIncoming: 170 },
] as const;

export function retimeClay(html: string, cut: number) {
  const first = /(id="scene-01"[^>]*data-duration=")7"/;
  const second = /(id="scene-02"[^>]*data-start=")7" data-duration="8"/;
  assert.match(html, first);
  assert.match(html, second);
  return html
    .replace(first, (_, start) => start + cut + '"')
    .replace(second, (_, start) => start + cut + '" data-duration="' + (15 - cut) + '"');
}
