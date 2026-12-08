import { Button } from "@ui-sdk/react/button";
import type { ComponentProps } from "react";

const intents = {
  primary:
    "border-transparent bg-action text-white enabled:hover:bg-action-hover enabled:hover:shadow-sm enabled:active:bg-action-hover",
  secondary:
    "border-edge bg-panel text-ink enabled:hover:border-focus enabled:hover:bg-control-hover enabled:active:bg-control-hover",
  quiet:
    "border-transparent bg-transparent text-ink enabled:hover:bg-control-hover enabled:active:bg-control-hover",
};

type Props = ComponentProps<typeof Button> & { intent?: keyof typeof intents };

export function ActionButton({
  intent = "secondary",
  className = "",
  type = "button",
  ...props
}: Props) {
  return (
    <Button
      {...props}
      type={type}
      className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-60 motion-safe:transition-[background-color,border-color,box-shadow,translate,scale] motion-safe:duration-200 motion-safe:enabled:hover:-translate-y-px motion-safe:enabled:active:translate-y-0 motion-safe:enabled:active:scale-[0.98] ${intents[intent]} ${className}`}
    />
  );
}
