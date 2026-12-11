import { createAgent } from "@ui-sdk/react/agent";
import { createRoot } from "react-dom/client";
import { DesktopUpdates, DesktopUpdateSettings } from "@/features/desktop-updates/desktop-updates";
import { ToastViewport } from "@/shared/ui/toast";

const currentVersion = "0.1.0-preview.7";
const version = "0.1.0-preview.8";
const commands: string[] = [];
const agent = createAgent({
  allow: (step) => !step.confirm || document.body.dataset.approved === "yes",
});
Object.assign(window, {
  __BESTGEN_DESKTOP_VERSION__: currentVersion,
  __TAURI_INTERNALS__: {
    async invoke(command: string) {
      if (command === "update_progress") return null;
      commands.push(command);
    },
  },
  fetch: async () => Response.json({ status: "available", currentVersion, version }),
  async pressRestart(component: "button" | "toast") {
    const target = agent.snapshot().find((item) => item.component === component && item.confirm);
    if (!target) throw new Error(`Missing confirmation on ${component}`);
    const args = component === "toast" ? ["Установить и перезапустить"] : [];
    const result = await agent.act({ steps: [{ ref: target.ref, action: "press", args }] });
    return { ok: result.ok, commands: [...commands] };
  },
});

createRoot(document.getElementById("app")!).render(
  <DesktopUpdates>
    <DesktopUpdateSettings />
    <ToastViewport />
  </DesktopUpdates>,
);
