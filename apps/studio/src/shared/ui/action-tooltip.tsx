"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import type { ComponentProps } from "react";

export function ActionTooltip({
  label,
  side = "top",
  ...trigger
}: ComponentProps<typeof TooltipTrigger> & {
  label: string;
  side?: ComponentProps<typeof TooltipContent>["side"];
}) {
  return (
    <Tooltip delay={250}>
      <TooltipTrigger {...trigger} />
      <TooltipContent
        side={side}
        sideOffset={8}
        className="z-50 rounded-md border border-edge bg-raised px-2.5 py-1.5 text-xs text-ink shadow-lg"
      >
        {label}
      </TooltipContent>
    </Tooltip>
  );
}
