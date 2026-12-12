import { createAgent } from "@ui-sdk/react/agent";
import { createRoot } from "react-dom/client";
import { NarrationSettings } from "@/features/narration/narration-settings";

const agent = createAgent({
  allow: (step) => !step.confirm || document.body.dataset.approved === "yes",
});
const requests: object[] = [];
Object.assign(window, {
  fetch: async (_url: string, init: RequestInit) => {
    if (init.method === "PUT") requests.push(JSON.parse(String(init.body)));
    return Response.json({
      provider: "polza",
      providers: {
        polza: {
          model: "custom/model",
          voice: "custom-voice",
          hasKey: true,
          label: "PolzaAI",
          keySource: requests.length ? "environment" : "local",
          models: [],
          defaultModel: "openai/gpt-4o-mini-tts",
          catalogStatus: "built-in",
        },
      },
    });
  },
  async pressNarrationButton(label: string) {
    const target = agent.snapshot().find((item) => item.label === label);
    if (!target) throw new Error(`Missing button: ${label}`);
    const result = await agent.act({ steps: [{ ref: target.ref, action: "press", args: [] }] });
    return { ok: result.ok, requests: [...requests] };
  },
});
createRoot(document.getElementById("app")!).render(<NarrationSettings />);
