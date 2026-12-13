import { createAgent } from "@ui-sdk/react/agent";
import { createRoot } from "react-dom/client";
import { NarrationControls } from "@/features/narration/narration-controls";
import { NarrationSettings } from "@/features/narration/narration-settings";

const agent = createAgent({
  allow: (step) => !step.confirm || document.body.dataset.approved === "yes",
});
let custom = false;
const samples = new Set<string>();
const requests: object[] = [];
Object.assign(window, {
  fetch: async (url: string, init: RequestInit) => {
    if (url.endsWith("/synthesize")) {
      requests.push({ url, method: init.method });
      document.body.dataset.failed = "yes";
      return Response.json({ message: "Синхронизация не завершена." }, { status: 422 });
    }
    if (url.endsWith("/variant/narration/settings")) {
      if (init.method === "PUT") {
        const body = JSON.parse(String(init.body));
        custom = body.mode === "custom";
        requests.push(body);
      }
      return Response.json({
        mode: custom ? "custom" : "inherit",
        effective: {
          provider: "gemini",
          model: "gemini-3.8-flash-tts",
          voice: "Kore",
          instructions: "Бодро",
          hasKey: true,
        },
        recording: document.body.dataset.recording
          ? { voice: "Puck", duration: 2.5, settingsChanged: true }
          : undefined,
      });
    }
    if (url.endsWith("/pending"))
      return Response.json({
        pending:
          !document.body.dataset.failed || document.body.dataset.updated
            ? null
            : { file: "assets/pending.wav", duration: 1.75, message: "Не удалось получить метки." },
        canTranscribe: Boolean(document.body.dataset.updated),
        source: "assets/active.wav",
      });
    if (url.endsWith("/retry-timing")) {
      requests.push({ url, method: init.method });
      return Response.json({ projectId: "variant" });
    }
    if (url.endsWith("/transcribe")) {
      const body = JSON.parse(String(init.body));
      requests.push(body);
      return Response.json({
        text: "Привет!",
        words: body.mode === "words" ? [{ word: "Привет", start: 0.14, end: 1.75 }] : undefined,
      });
    }
    if (url.endsWith("/sample")) {
      const body = JSON.parse(String(init.body));
      requests.push(body);
      const { allowSynthesis, ...params } = body;
      const key = JSON.stringify(params);
      const cached = samples.has(key);
      if (!cached && !allowSynthesis)
        return Response.json({ ...params, status: "confirmation-required" });
      samples.add(key);
      return Response.json({
        ...params,
        status: "ready",
        cached,
        audioMime: "audio/mpeg",
        audioBase64: document.body.dataset.sample,
      });
    }
    if (url.endsWith("/check")) {
      requests.push(JSON.parse(String(init.body)));
      return Response.json({ verification: "connection" });
    }
    if (init.method === "PUT") requests.push(JSON.parse(String(init.body)));
    return Response.json({
      provider: document.body.dataset.provider ?? "polza",
      providers: {
        gemini: {
          model: "gemini-3.8-flash-tts",
          voice: "Kore",
          label: "Google Gemini",
          hasKey: true,
          keySource: "environment",
          defaultModel: "gemini-3.8-flash-tts",
          models: [
            {
              id: "gemini-3.8-flash-tts",
              label: "Gemini 3.8 Flash TTS",
              capabilities: { instructions: true, audioTags: true },
              voices: [
                { id: "Kore", label: "Kore", description: "Решительный" },
                { id: "Aoede", label: "Aoede", description: "Лёгкий" },
              ],
            },
            {
              id: "gemini-3.8-flash-lite-tts",
              label: "Gemini 3.8 Flash-Lite TTS",
              capabilities: { instructions: true },
              voices: [{ id: "Puck", label: "Puck" }],
            },
          ],
          catalogStatus: "built-in",
        },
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
  async actOnNarration(label: string, value?: string) {
    const target = agent.snapshot().find((item) => item.label === label);
    if (!target) throw new Error(`Missing control: ${label}`);
    const result = await agent.act({
      steps: [
        {
          ref: target.ref,
          action: value !== undefined ? "setValue" : "press",
          args: value !== undefined ? [value] : [],
        },
      ],
    });
    return { ok: result.ok, requests: [...requests] };
  },
});
createRoot(document.getElementById("app")!).render(
  document.body.dataset.controls ? (
    <NarrationControls
      visible
      project={{ projectId: "variant", revision: "v1", previewUrl: "/preview/index.html" }}
      onUpdated={(project) => {
        document.body.dataset.updated = project.projectId;
      }}
    />
  ) : (
    <NarrationSettings />
  ),
);
