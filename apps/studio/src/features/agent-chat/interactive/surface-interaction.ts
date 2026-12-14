import type { animationForm } from "@bestgen/interactive-chat/animation";
import { createContext } from "react";

export const SurfaceInteraction = createContext<{
  disabled: boolean;
  readOnly: boolean;
  labels: ReadonlyMap<string, string>;
  motion?: ReturnType<typeof animationForm>;
}>({ disabled: true, readOnly: false, labels: new Map() });
