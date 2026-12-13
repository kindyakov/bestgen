import { AudioLines, FileText, Palette } from "lucide-react";

export const briefLabels = { scenario: "Сценарий", design: "Дизайн", narration: "Текст диктора" };

export const projectDocuments = [
  { field: "scenario", label: briefLabels.scenario, icon: FileText },
  { field: "design", label: briefLabels.design, icon: Palette },
  { field: "narration", label: "Озвучка", icon: AudioLines },
] as const;
