"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { ActionButton } from "../ui/action-button";
import { themeStorageKey } from "./theme-preference";

type Theme = "light" | "dark";

export function ThemeControl() {
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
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
          localStorage.setItem(themeStorageKey, next);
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
