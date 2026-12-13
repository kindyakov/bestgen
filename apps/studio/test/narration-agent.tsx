import { useRef, useState } from "react";
import { createTabsController } from "@ui-sdk/react/tabs";
import { Textarea } from "@ui-sdk/react/textarea";
import { BriefPanel } from "@/features/video-brief/brief-panel";
import { PauseControl } from "@/features/narration/pause-control";
import { ToastViewport } from "@/shared/ui/toast";
import { createAgent } from "@ui-sdk/react/agent";
import { createRoot } from "react-dom/client";
import { NarrationControls } from "@/features/narration/narration-controls";
import { NarrationSettings } from "@/features/narration/settings/narration-settings";

const agent = createAgent({
  allow: (step) => !step.confirm || document.body.dataset.approved === "yes",
});
let custom = false;
const samples = new Set<string>();
const requests: object[] = [];
const paragraphs = ["Начало.", "Где мы?\nСередина.", "Конец."];
let script = paragraphs.join("\n\n");
let recorded = false;
let selected = "b";
const track = {
  id: "track",
  status: "completed",
  duration: 7,
  createdAt: "2026-01-02T00:00:00Z",
  totalFragments: 3,
  readyFragments: 3,
  hasAudio: true,
};
function fragments() {
  return Response.json({
    fragments: script.split("\n\n").map((text, index) => {
      const middle = index === 1;
      const midpoint = recorded ? (selected === "b" ? 5 : 6) : 4;
      const changed = text !== paragraphs[index];
      const takes = [{ id: "a", text: paragraphs[index], duration: 2, compatible: !changed }];
      if (middle && recorded) takes.push({ id: "b", text, duration: 3, compatible: true });
      if (middle && newTake) takes.push({ id: "c", text, duration: 4, compatible: true });
      return {
        id: String(index),
        text,
        synthesisText: text,
        status: changed && !recorded ? "changed" : "ready",
        activeTake: middle && recorded ? selected : changed ? undefined : "a",
        start: index === 2 ? midpoint : index * 2,
        end: index === 0 ? 2 : index === 1 ? midpoint : midpoint + 2,
        duration: middle ? midpoint - 2 : 2,
        takes: takes.map((take) => ({
          ...take,
          provider: "gemini",
          model: "gemini-3.8-flash-tts",
          voice: "Kore",
          instructions: "Бодро",
          dialogue:
            middle && take.id !== "c"
              ? {
                  speakers: [
                    { id: "Анна", voice: "Kore" },
                    { id: "Иван", voice: "Puck" },
                  ],
                  lines: [
                    { speaker: "Иван", text: "Где мы?", instructions: "Тихо" },
                    {
                      speaker: "Анна",
                      text: take.id === "a" ? "Середина." : "У метро.",
                      instructions: "Бодро",
                    },
                  ],
                }
              : undefined,
          settingsMatch: !middle || take.id === "c",
          createdAt: track.createdAt,
        })),
      };
    }),
  });
}
let newTake = false;
const dictionaries = new Map<string, object>();
Object.assign(window, {
  fetch: async (url: string, init: RequestInit) => {
    if (url.endsWith("/brief/narration")) {
      if (init.method === "PUT") script = JSON.parse(String(init.body)).text;
      return Response.json({ text: script, version: "v1" });
    }
    if (document.body.dataset.issue === "conflict" && url.endsWith("/fragments"))
      return fragments();
    if (document.body.dataset.fragments) {
      if (url.endsWith("/fragments")) return fragments();
      if (url.endsWith("/jobs/plan"))
        return Response.json({
          characters: 25,
          fingerprint: "test",
          totalFragments: 3,
          readyFragments: 2,
          newFragments: 1,
        });
      if (url.endsWith("/jobs")) {
        if (init.method === "GET") return Response.json({ jobs: recorded ? [track] : [] });
        recorded = true;
        return Response.json(track);
      }
      if (url.endsWith("/fragments/1/takes")) {
        requests.push(JSON.parse(String(init.body)));
        selected = "c";
        newTake = true;
        return Response.json({ ...track, id: "clip", kind: "clip", fragment: "1", duration: 4 });
      }
      if (url.endsWith("/fragments/1/selection")) {
        const body = JSON.parse(String(init.body));
        requests.push(body);
        selected = body.take;
        return fragments();
      }
      if (url.endsWith("/fragments/assemble")) {
        requests.push({ assembly: JSON.parse(String(init.body)) });
        return selected === "c"
          ? Response.json({ ...track, id: "long", duration: 8 })
          : Response.json({ message: "Сборка не удалась" }, { status: 422 });
      }
    }
    if (url.endsWith("/settings/pronunciation")) {
      if (init.method === "PUT") {
        const body = JSON.parse(String(init.body));
        requests.push({ url, body });
        dictionaries.set(url, body);
      }
      return Response.json(dictionaries.get(url) ?? { entries: [] });
    }
    if (url.endsWith("/settings/storage"))
      return Response.json({
        samplesBytes: init.method === "DELETE" ? 0 : 2097152,
        intermediateBytes: 5242880,
      });
    if (document.body.dataset.local && init.method === "POST" && url.includes("/jobs")) {
      requests.push(JSON.parse(String(init.body)));
      return Response.json({
        characters: 100,
        fingerprint: "local",
        readyFragments: 2,
        totalFragments: 2,
        newFragments: 0,
        status: "completed",
        duration: 20,
        id: "first",
        createdAt: "2026-01-02T00:00:00Z",
      });
    }
    if (document.body.dataset.start && url.endsWith("/jobs") && init.method === "POST")
      document.body.dataset.job = "queued";
    if (document.body.dataset.job && url.includes("/jobs")) {
      const state = document.body.dataset;
      if (init.method === "DELETE") {
        if (state.protected)
          return Response.json({ message: "Сборка уже используется." }, { status: 409 });
        delete state.job;
        return Response.json({ deleted: true });
      }
      if (url.endsWith("/resume")) {
        requests.push(JSON.parse(String(init.body)));
        state.job = "synthesizing";
      }
      if (url.endsWith("/cancel")) state.job = "cancelled";
      if (url.endsWith("/apply")) {
        state.job = "completed";
        state.protected = "yes";
      }
      const job = {
        id: "first",
        kind: state.kind,
        status: state.job,
        deletionBlocked: state.protected ? "Сборка нужна для текущей дорожки." : undefined,
        recognitionProviders:
          state.marks === "cached"
            ? []
            : state.marks === "unknown"
              ? undefined
              : state.issue === "pause"
                ? ["RouterAI"]
                : ["Google Gemini", "PolzaAI"],
        fit:
          state.issue === "fit" && state.job === "failed"
            ? { requiredSpeed: 95 / 60, targetDuration: 60, limit: 1.15 }
            : undefined,
        timingIssue:
          ["timing", "conflict"].includes(state.issue ?? "") && state.job === "failed"
            ? {
                message: "Событие «title» · фраза «Цены растут»",
                canRecognize: state.issue === "timing",
              }
            : undefined,
        pauseIssue:
          state.issue === "pause" && state.job === "failed"
            ? { message: "Нужны границы слов.", canRecognize: true }
            : undefined,
        createdAt: "2026-01-02T00:00:00Z",
        totalFragments: 3,
        readyFragments: 1,
        duration: state.issue === "fit" ? 95 : 12,
        hasAudio: true,
      };
      return Response.json(
        init.method === "GET"
          ? { jobs: [job], active: state.job === "synthesizing" ? "first" : undefined }
          : job,
      );
    }
    if (url.endsWith("/jobs/plan")) {
      requests.push({ url, method: init.method });
      return Response.json({
        characters: 1200,
        fingerprint: "approved-input",
        totalFragments: 3,
        readyFragments: 1,
        newFragments: 2,
      });
    }
    if (url.endsWith("/jobs")) {
      if (init.method === "GET") return Response.json({ jobs: [] });
      requests.push({ url, method: init.method });
      if (JSON.parse(String(init.body)).fingerprint !== "approved-input")
        throw new Error("Missing fingerprint");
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
          document.body.dataset.issue === "timing"
            ? { file: "assets/pending.wav", jobId: "first", duration: 12, message: "Нет меток" }
            : !document.body.dataset.failed || document.body.dataset.updated
              ? null
              : {
                  file: "assets/pending.wav",
                  duration: 1.75,
                  message: "Не удалось получить метки.",
                  recognitionProviders: ["Google Gemini"],
                },
        canTranscribe: Boolean(document.body.dataset.updated),
        recognitionProviders: document.body.dataset.marks === "cached" ? [] : ["PolzaAI"],
        hasTranscript: Boolean(document.body.dataset.fragments),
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
        discrepancies: document.body.dataset.fragments
          ? [
              { kind: "missing", expected: "Начало", start: 0 },
              { kind: "number", expected: "10", actual: "20", start: 2.1, fragmentId: "1" },
              { kind: "repeated", actual: "Конец", start: 4.5 },
            ]
          : [],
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
const tabs = createTabsController();
const root = createRoot(document.getElementById("app")!);
Object.assign(window, {
  openRevision(revision: string) {
    root.render(<Studio revision={revision} />);
  },
  openOtherProject() {
    root.render(
      <>
        <ToastViewport />
        <div>Второй проект</div>
      </>,
    );
  },
});
function Editor() {
  const editor = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState("Привет мир");
  return (
    <>
      <Textarea aria-label="Текст диктора" ref={editor} value={value} onValueChange={setValue} />
      <PauseControl editor={editor} onChange={setValue} />
    </>
  );
}
function Studio({ revision }: { revision: string }) {
  return document.body.dataset.editor ? (
    <Editor />
  ) : document.body.dataset.controls ? (
    <>
      <ToastViewport />
      <NarrationControls
        renderDocument={
          document.body.dataset.fragments || document.body.dataset.issue === "conflict"
            ? (fragments, onDirty) => (
                <BriefPanel
                  controller={tabs}
                  field="narration"
                  projectId="variant"
                  revision={revision}
                  visible
                  fragments={fragments}
                  onDirty={onDirty}
                />
              )
            : undefined
        }
        showFragments={() => {
          tabs.select("fragments");
          tabs.focus();
        }}
        editText={() => {
          document.body.dataset.editing = "yes";
        }}
        visible
        project={{ projectId: "variant", revision, previewUrl: "/preview/index.html" }}
        onUpdated={(project) => {
          document.body.dataset.updated = project.projectId;
        }}
      />
    </>
  ) : (
    <NarrationSettings />
  );
}
root.render(<Studio revision="v1" />);
