import type { SurfaceAppearance } from "@bestgen/interactive-chat/catalog";
import type { CSSProperties } from "react";

type ThemeStyle = CSSProperties & Record<`--bestgen-${string}`, string | undefined>;

const radius = { none: 0, small: "0.25rem", medium: "0.5rem", large: "0.875rem" };
const cardWidths = { small: "22rem", medium: "32rem", large: "48rem" };
const cardPadding = { small: "0.5rem", medium: "0.875rem", large: "1.25rem" };
const buttonPadding = {
  small: "0.25rem 0.5rem",
  medium: "0.375rem 0.75rem",
  large: "0.625rem 1rem",
};
const buttonSize = {
  small: { minHeight: "2rem", fontSize: "0.8125rem" },
  medium: { minHeight: "2.25rem", fontSize: "0.875rem" },
  large: { minHeight: "2.625rem", fontSize: "1rem" },
};

function colors(color: NonNullable<SurfaceAppearance["color"]>) {
  if (color === "accent")
    return {
      background: "var(--bestgen-action)",
      foreground: "var(--bestgen-on-action)",
      hover: "var(--bestgen-action-hover)",
    };
  if (color === "panel" || color === "raised")
    return {
      background: `var(--bestgen-${color})`,
      foreground: "var(--bestgen-ink)",
      hover: "var(--bestgen-control-hover)",
    };
  const [red, green, blue] = [1, 3, 5].map((index) => {
    const channel = Number.parseInt(color.slice(index, index + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const light = 0.2126 * red + 0.7152 * green + 0.0722 * blue >= 0.17913;
  return {
    background: color,
    foreground: light ? "#000000" : "#ffffff",
    hover: `color-mix(in srgb, ${color} 86%, ${light ? "white" : "black"})`,
  };
}

export function cardStyle(appearance: SurfaceAppearance): ThemeStyle {
  const { color, size, padding, radius: corner } = appearance;
  const style: ThemeStyle = {
    maxWidth: size && cardWidths[size],
    padding: padding && cardPadding[padding],
    borderRadius: corner && radius[corner],
  };
  if (!color) return style;
  const { background, foreground } = colors(color);
  style.backgroundColor = background;
  if (color === "raised" || color === "panel") return style;
  // Keep the text, inner controls and focus indicator legible on a custom background.
  return {
    ...style,
    color: foreground,
    "--bestgen-ink": foreground,
    "--bestgen-subtle": foreground,
    "--bestgen-edge": `color-mix(in srgb, ${background}, ${foreground} 65%)`,
    "--bestgen-panel": background,
    "--bestgen-raised": background,
    "--bestgen-control-hover": background,
    "--bestgen-focus": foreground,
  };
}

export function buttonStyle(appearance: SurfaceAppearance): ThemeStyle {
  const { color, size, padding, radius: corner } = appearance;
  const style: ThemeStyle = {
    ...(size && buttonSize[size]),
    padding: padding && buttonPadding[padding],
    borderRadius: corner && radius[corner],
  };
  if (!color || color === "accent") return style;
  const { background, foreground, hover } = colors(color);
  // ActionButton already uses these tokens for default and hover states.
  return {
    ...style,
    "--bestgen-action": background,
    "--bestgen-action-hover": hover,
    "--bestgen-on-action": foreground,
  };
}
