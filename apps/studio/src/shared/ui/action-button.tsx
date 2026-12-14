import { Button } from "@ui-sdk/react/button";
import type { ComponentProps } from "react";

const intents = {
  primary:
    "border-transparent bg-action text-on-action enabled:hover:bg-action-hover enabled:active:brightness-90",
  secondary: "border-edge bg-raised text-ink enabled:hover:bg-control-hover enabled:active:bg-edge",
  danger:
    "border-transparent bg-[#a82d3d] text-white enabled:hover:bg-[#902637] enabled:active:brightness-90",
  quiet:
    "border-transparent bg-transparent text-ink enabled:hover:bg-control-hover enabled:active:bg-edge",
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
      className={`inline-flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-md border px-3 text-sm font-semibold whitespace-nowrap transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-45 ${intents[intent]} ${className}`}
    />
  );
}
