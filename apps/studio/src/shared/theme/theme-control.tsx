"use client";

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
    <ActionButton
      title={action}
      aria-label={action}
      onClick={() => {
        const next = theme === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        localStorage.setItem(storageKey, next);
        setTheme(next);
      }}
    >
      <ThemeIcon aria-hidden="true" className="size-[1.05rem] shrink-0" />
      <span className="hidden sm:inline">{action}</span>
    </ActionButton>
  );
}
