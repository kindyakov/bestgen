import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm, rmdir } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test.skipIf(process.platform !== "win32")(
  "Windows installer retries a reset connection and verifies the replacement download",
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "bestgen-download-"));
    const archive = join(directory, "Bestgen Studio.tar.gz");
    const downloadScript = fileURLToPath(
      new URL("../apps/desktop/src-tauri/download-runtime.ps1", import.meta.url),
    );
    const runtime = "Bestgen runtime fixture";
    const sha256 = createHash("sha256").update(runtime).digest("hex");
    const headers = `HTTP/1.1 200 OK\r\nContent-Length: ${Buffer.byteLength(runtime)}\r\nConnection: close\r\n\r\n`;
    let requests = 0;
    const server = createServer((socket) => {
      socket.once("data", () => {
        requests += 1;
        if (requests === 1) {
          socket.write(headers + runtime.slice(0, 7), () => {
            setTimeout(() => socket.resetAndDestroy(), 75);
          });
        } else {
          socket.end(headers + runtime);
        }
      });
    });

    try {
      await new Promise<void>((ready) => {
        server.listen(0, "127.0.0.1", ready);
      });
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing test HTTP port.");
      const downloader = Bun.spawn(
        [
          "powershell.exe",
          "-NoProfile",
          "-File",
          downloadScript,
          "-Url",
          `http://127.0.0.1:${address.port}/runtime`,
          "-Sha256",
          sha256,
          "-Archive",
          archive,
        ],
        {
          env: { ...process.env, BESTGEN_INSTALLER_TEST_URL: "" },
          signal: AbortSignal.timeout(8_000),
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      const [exitCode, output, errors] = await Promise.all([
        downloader.exited,
        new Response(downloader.stdout).text(),
        new Response(downloader.stderr).text(),
      ]);
      expect(exitCode, `${output}\n${errors}`).toBe(0);
      expect(requests).toBe(2);
      expect(await Bun.file(archive).text()).toBe(runtime);
    } finally {
      server.close();
      await rm(archive, { force: true });
      await rmdir(directory);
    }
  },
  10_000,
);
