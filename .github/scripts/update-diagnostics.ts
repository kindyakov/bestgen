import { mkdir, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Page } from "puppeteer-core";
import { desktopPorts } from "../../scripts/desktop-ports";

// Never serialize arbitrary console messages, attributes, log lines or form values.
function classify(line: string) {
  if (line.startsWith("{")) {
    try {
      const { msg, status, durationMs } = JSON.parse(line);
      if (
        [
          "server.listening",
          "http.completed",
          "composition.published",
          "preview.player_ready",
        ].includes(msg)
      ) {
        return [
          msg,
          Number.isInteger(status) ? "HTTP " + status : "",
          Number.isInteger(durationMs) ? durationMs + "ms" : "",
        ]
          .filter(Boolean)
          .join(" ");
      }
    } catch {
      // The first log line may be truncated.
    }
  }
  return (
    line
      .match(
        /\b(?:TypeError|SyntaxError|ReferenceError|RangeError|error|warn|info|debug|failed|timeout|download|update|archive|installer|runtime|WebView2|Studio|ENOENT|EPERM|EACCES|ECONNREFUSED|ERR_CONNECTION_REFUSED|ERR_FAILED|ERR_ABORTED|HTTP [45]\d\d|exit code \d{1,3}|curl: \(\d{1,3}\))\b/gi,
      )
      ?.slice(0, 12)
      .join(" ") ?? "[redacted]"
  );
}

function logTail(file: string) {
  const offset = Bun.file(file).size || 0;
  return async () => {
    const current = Bun.file(file);
    if (!current.size || current.size <= offset) return [];
    const text = await current.slice(Math.max(offset, current.size - 16384)).text();
    return text.replaceAll("\0", "").split(/\r?\n/).filter(Boolean).slice(-40).map(classify);
  };
}

export function updateDiagnostics(workspace: string) {
  const studio = logTail(join(process.env.LOCALAPPDATA!, "dev.bestgen.desktop/logs/studio.log"));
  const installer = logTail(join(workspace, "setup.log"));
  const events: string[] = [];
  let page: Page | undefined;
  const note = (kind: string, value: string) => {
    events.push(kind + " " + classify(value));
    if (events.length > 40) events.shift();
  };
  return {
    step: "prepare previous version",
    setupRequested: false,
    runtimeSize: 0,
    runtimeBytes: 0,
    checkpoints: [] as number[],
    attach(current: Page) {
      if (page === current) return;
      page = current;
      page.on("pageerror", (e) => note("page", String(e)));
      page.on("console", (e) => note(e.type(), e.text()));
      page.on("response", (r) => {
        if (r.status() >= 400) note("response", "HTTP " + r.status());
      });
      page.on("requestfailed", (r) => note("request", r.failure()?.errorText ?? ""));
    },
    async save() {
      const root = resolve(import.meta.dir, "../../release/update-diagnostics");
      await mkdir(root, { recursive: true });
      const dir = await mkdtemp(join(root, "failure-"));
      const report = {
        step: this.step,
        setupRequested: this.setupRequested,
        runtimeSize: this.runtimeSize,
        runtimeBytes: this.runtimeBytes,
        checkpoints: this.checkpoints,
        events,
        studio: await studio().catch(() => []),
        installer: await installer().catch(() => []),
      };
      await Bun.write(join(dir, "report.json"), JSON.stringify(report, null, 2));
      process.stderr.write("WebView2 diagnostics: " + dir + "\n");
      if (
        !page ||
        page.isClosed() ||
        !page.url().startsWith(`http://127.0.0.1:${desktopPorts.studio}/`)
      )
        return;
      const visible = await page.evaluate(() => {
        const labels = [
          "Настройки",
          "Создать вариант",
          "Воспроизвести",
          "Обновить",
          "Установить и перезапустить",
          "Таймлайн",
          "Проверить обновления",
          "Закрыть",
        ];
        const style = document.createElement("style");
        style.textContent =
          'input,textarea,select,iframe,canvas,video,img,[contenteditable],[role=textbox],[aria-label="Предпросмотр композиции"]{opacity:0!important;transition:none!important} *::before,*::after{content:none!important}';
        document.head.append(style);
        const result = [
          ...document.querySelectorAll(
            "button,input,[role=dialog],[role=menuitem],[role=progressbar],[data-slot=toast],section",
          ),
        ]
          .filter((el) => el.checkVisibility() && el.getClientRects().length)
          .slice(0, 100)
          .map((el) => {
            const name = el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "";
            const role = el.getAttribute("role") ?? "";
            const progress = el.getAttribute("aria-valuenow");
            return {
              tag: el.tagName,
              role: ["dialog", "menuitem", "progressbar", "alert", "status"].includes(role)
                ? role
                : undefined,
              label: labels.includes(name) ? name : undefined,
              progress: progress && /^\d{1,3}$/.test(progress) ? Number(progress) : undefined,
            };
          });
        // The run has failed. Keep layout and known actions, mask all other text.
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (node.parentElement?.matches("script,style")) continue;
          if (!labels.includes(node.textContent?.trim() ?? ""))
            node.textContent = node.textContent?.replace(/\S/g, "•") ?? "";
        }
        return result;
      });
      await Bun.write(join(dir, "visible.json"), JSON.stringify(visible, null, 2));
      await page.screenshot({ path: join(dir, "webview.png") });
    },
  };
}
