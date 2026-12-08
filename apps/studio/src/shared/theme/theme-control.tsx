"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { ActionButton } from "../ui/action-button";

const storageKey = "bestgen.theme";
type Theme = "light" | "dark";

export function ThemeControl() {
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    const saved = localStorage.getItem(storageKey);
    const preferred = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    const selected = saved === "dark" || saved === "light" ? saved : preferred;
    document.documentElement.dataset.theme = selected;
    setTheme(selected);
  }, []);

  const ThemeIcon = theme === "dark" ? Sun : Moon;
  const action = theme === "dark" ? "Светлая тема" : "Тёмная тема";

  return (
    <Tooltip delay={250}>
      <TooltipTrigger
        render={<ActionButton intent="quiet" className="size-9 px-0" />}
        aria-label={action}
        onClick={() => {
          const next = theme === "dark" ? "light" : "dark";
          document.documentElement.dataset.theme = next;
          localStorage.setItem(storageKey, next);
          setTheme(next);
        }}
      >
        <ThemeIcon aria-hidden="true" className="size-[1.05rem] shrink-0" />
      </TooltipTrigger>
      <TooltipContent className="z-50 rounded-md border border-edge bg-raised px-2.5 py-1.5 text-xs text-ink">
        {action}
      </TooltipContent>
    </Tooltip>
  );
}
