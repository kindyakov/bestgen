import { mkdtemp, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { desktopPorts } from "../../scripts/desktop-ports";

const release =
  process.env.BESTGEN_INSTALLER_ARTIFACTS ?? resolve(import.meta.dir, "../../release");
const installer = join(release, "Bestgen-windows-x64-setup.exe");
const archive = Bun.file(join(release, "Bestgen-windows-x64-runtime.tar.gz"));
const published = process.argv.includes("--published");
const update = process.argv.includes("--update");
const updateVersion =
  process.env.BESTGEN_DESKTOP_VERSION ??
  (await Bun.file(resolve(import.meta.dir, "../../apps/desktop/src-tauri/tauri.conf.json")).json())
    .version;
if (published && update) throw new Error("Run the in-app update against local CI artifacts.");
const size = (await stat(installer)).size;
if (size > 100_000_000) throw new Error(`Setup exceeds 100 MB: ${size} bytes.`);
if (!published && !(await archive.exists()))
  throw new Error("Missing Bestgen Studio runtime archive.");

const requestCounts = new Map<string, number>();
const server = published
  ? undefined
  : Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const path = new URL(request.url).pathname;
        if (request.method !== "GET") return new Response(null, { status: 405 });
        requestCounts.set(path, (requestCounts.get(path) ?? 0) + 1);
        if (path === "/runtime") return new Response(archive);
        if (path === "/incorrect") return new Response("incorrect archive");
        return new Response(null, { status: 404 });
      },
    });

const parent = await mkdtemp(join(tmpdir(), "bestgen-installer-"));
try {
  const child = Bun.spawn(
    [
      "powershell.exe",
      "-NoProfile",
      "-File",
      join(import.meta.dir, "test-desktop-installer.ps1"),
      "-Installer",
      installer,
      "-Destination",
      join(parent, update ? "Bestgen Тест" : "Bestgen Desktop"),
      "-Ports",
      Object.values(desktopPorts).join(","),
      "-WorkerPort",
      desktopPorts.workerDeck,
      ...(server ? ["-RuntimeServer", server.url.origin] : []),
      ...(update ? ["-UpdateVersion", updateVersion] : []),
    ],
    {
      stdout: "inherit",
      stderr: "inherit",
    },
  );
  const exitCode = await child.exited;
  if (exitCode !== 0) throw new Error(`Installer smoke test failed with code ${exitCode}.`);
  if (server) {
    for (const [path, count] of [
      ["/incorrect", 1],
      ["/missing", 1],
      ["/runtime", 2],
    ] as const) {
      if ((requestCounts.get(path) ?? 0) < count)
        throw new Error(`Setup did not make the expected requests to ${path}.`);
    }
    if (requestCounts.has("/offline"))
      throw new Error("Setup tried to download a cached update again.");
  }
  process.stdout.write(`Network setup passed. Setup: ${size} bytes.\n`);
  const cleanup = await realpath(parent);
  if (dirname(cleanup).toLowerCase() !== (await realpath(tmpdir())).toLowerCase()) {
    throw new Error(`Unexpected installer test directory: ${cleanup}`);
  }
  await rm(cleanup, { recursive: true, force: true });
} finally {
  server?.stop(true);
}
