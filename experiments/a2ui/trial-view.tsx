"use client";

import { A2uiSurface } from "@a2ui/react";
import { MessageProcessor, type ProcessableMessage } from "@a2ui/web_core";
import { useEffect, useRef, useState } from "react";
import { catalog } from "./catalog";

type Trial = {
  busy: boolean;
  queue?: string;
  queueError?: string;
  messages: ProcessableMessage[];
  chat: { messages: { id: string; role?: string; text?: string }[] };
};

async function request(base: string, path: string, method = "GET", data?: object) {
  const response = await fetch(base + path, {
    method,
    ...(data && { headers: { "content-type": "application/json" }, body: JSON.stringify(data) }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body;
}

export function TrialView({ base }: { base: string }) {
  const [id, setId] = useState("");
  const [trial, setTrial] = useState<Trial>();
  const [error, setError] = useState("");
  const [started, setStarted] = useState(false);
  const [sending, setSending] = useState(false);
  const reply = useRef<(choice: string, comment: string) => void>(() => {});
  const [processor] = useState(
    () =>
      new MessageProcessor([catalog], undefined, {
        unifiedOutbound: true,
        outboundListener: (message) => {
          if (!("action" in message) || message.action.name !== "select") return;
          const context = message.action.context;
          const choice = context?.choice;
          const comment = context?.comment;
          if (Array.isArray(choice) && choice.length === 1 && typeof choice[0] === "string")
            reply.current(choice[0], typeof comment === "string" ? comment : "");
          else setError("Выберите одну концепцию.");
        },
      }),
  );
  const committed = useRef(0);

  useEffect(() => {
    const saved = new URLSearchParams(location.search).get("trial");
    if (saved && /^[a-f0-9-]{36}$/.test(saved)) {
      setId(saved);
      setStarted(true);
    }
  }, []);

  const handleError = (reason: unknown) =>
    setError(reason instanceof Error ? reason.message : String(reason));
  const accept = (snapshot: Trial) => {
    if (snapshot.messages.length < committed.current) return;
    processor.processMessages(snapshot.messages.slice(committed.current));
    committed.current = snapshot.messages.length;
    setTrial(snapshot);
  };

  useEffect(() => {
    if (!id) return;
    let active = true;
    const timer = setInterval(async () => {
      try {
        const snapshot = await request(base, "/" + id);
        if (active) accept(snapshot);
      } catch (reason) {
        if (active) handleError(reason);
      }
    }, 350);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [base, id, processor]);

  async function start() {
    setStarted(true);
    setError("");
    try {
      const created = await request(base, "/trials", "POST", { mode: "express" });
      setId(created.id);
      history.replaceState(null, "", "?trial=" + created.id);
      accept(await request(base, `/${created.id}/start`, "POST", {}));
    } catch (reason) {
      handleError(reason);
    }
  }

  reply.current = async (choice, comment) => {
    if (sending || trial?.busy) return;
    setSending(true);
    setError("");
    try {
      accept(await request(base, `/${id}/reply`, "POST", { choice, comment }));
    } catch (reason) {
      handleError(reason);
    } finally {
      setSending(false);
    }
  };

  async function action(name: string, method: string) {
    try {
      await request(base, `/${id}/${name}`, method, method === "POST" ? {} : undefined);
      accept(await request(base, `/${id}`));
    } catch (reason) {
      handleError(reason);
    }
  }

  return (
    <aside
      aria-label="Эксперимент A2UI"
      style={{ position: "relative", maxWidth: 480, padding: 18, overflow: "auto" }}
    >
      <h1>Выбор концепции</h1>
      {!started && (
        <button type="button" onClick={start}>
          Получить концепции от Codex
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {trial?.queueError && <p role="alert">{trial.queueError}</p>}
      {trial?.busy && (
        <div>
          <p role="status">Codex работает</p>
          <button type="button" onClick={() => action("steer", "POST")}>
            Уточнить текущий ход
          </button>
          {trial.queue ? (
            <p role="status">
              {trial.queue}{" "}
              <button type="button" onClick={() => action("queue", "DELETE")}>
                Отменить
              </button>
            </p>
          ) : (
            <button type="button" onClick={() => action("queue", "POST")}>
              Поставить уточнение в очередь
            </button>
          )}
        </div>
      )}
      <div inert={sending || trial?.busy}>
        {Array.from(processor.model.surfacesMap.values(), (surface) => (
          <A2uiSurface key={surface.id} surface={surface} />
        ))}
      </div>
      {trial?.chat.messages
        .filter(({ role }) => role === "agent")
        .map(({ id, text }) => (
          <p key={id}>{text}</p>
        ))}
    </aside>
  );
}
