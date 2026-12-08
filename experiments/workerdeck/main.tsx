import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { WorkerDeckClient } from "@workerdeck/client";
import { SessionPanel } from "@workerdeck/ui";

const client = new WorkerDeckClient({ baseUrl: location.origin + "/v1" });
async function project() {
  const response = await fetch("./project.json", { cache: "no-store" });
  if (!response.ok) throw new Error("Не удалось открыть проект");
  return response.json();
}
function Studio() {
  const [session, setSession] = useState("");
  const [error, setError] = useState("");
  const [html, setHtml] = useState("");
  const [folder, setFolder] = useState("");
  useEffect(() => {
    let live = true;
    let revision = "";
    let loading = false;
    async function refresh() {
      if (loading) return;
      loading = true;
      try {
        const data = await project();
        if (data.revision !== revision) {
          const response = await fetch("./preview.json?v=" + data.revision, { cache: "no-store" });
          if (!response.ok) throw new Error("Сцена недоступна");
          const preview = await response.json();
          if (live) {
            setHtml(preview.html);
            setFolder(data.folder);
          }
          revision = data.revision;
        }
      } catch {
        /* The gateway may be restarting. */
      } finally {
        loading = false;
      }
    }
    void refresh();
    const timer = setInterval(refresh, 1200);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (!folder) return;
    let live = true;
    async function open() {
      const storageKey = "bestgen:workerdeck:" + folder;
      await navigator.locks.request(storageKey, async () => {
        const sessions = await client.listSessions();
        const existing = sessions.find(
          (s) =>
            s.cwd?.toLowerCase() === folder.toLowerCase() &&
            s.profile === "codex" &&
            s.agent?.name === "Bestgen",
        );
        const result =
          existing ??
          (await client.createSession({
            cwd: folder,
            profile: "codex",
            agent: { name: "Bestgen" },
          }));
        if (live) setSession(result.id);
      });
    }
    open().catch((e) => {
      if (live) setError(String(e));
    });
    return () => {
      live = false;
    };
  }, [folder]);
  return (
    <main>
      <section className="preview">
        <header>
          Bestgen <span>Предпросмотр</span>
        </header>
        {html && <iframe title="Предпросмотр сцены" sandbox="allow-scripts" srcDoc={html} />}
      </section>
      <aside>
        <header>Чат с Codex</header>
        {error && <p role="alert">{error}</p>}
        {session && <SessionPanel key={session} client={client} sessionId={session} />}
      </aside>
    </main>
  );
}
createRoot(document.getElementById("app")!).render(<Studio />);
