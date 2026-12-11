import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";

const releaseRepository = "https://github.com/kindyakov/bestgen";
const releaseApi = "https://api.github.com/repos/kindyakov/bestgen/releases";
const setupName = "Bestgen-windows-x64-setup.exe";
const runtimeName = "Bestgen-windows-x64-runtime.tar.gz";
const versionPattern =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const releaseSchema = z.object({
  tag_name: z.string(),
  draft: z.boolean(),
  prerelease: z.boolean(),
  assets: z.array(
    z.object({ name: z.string(), state: z.string(), digest: z.unknown().optional() }),
  ),
});
const statusSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("disabled") }),
  z.object({ status: z.literal("current"), currentVersion: z.string() }),
  z.object({ status: z.literal("unavailable"), currentVersion: z.string() }),
  z.object({
    status: z.literal("available"),
    currentVersion: z.string(),
    version: z.string(),
    downloadUrl: z.string(),
  }),
]);

function parseVersion(version: string) {
  const match = versionPattern.exec(version);
  if (match?.[1]?.split(".").some((part) => /^0\d+$/.test(part))) return null;
  return match;
}

async function checkDesktopUpdate(currentVersion: string): Promise<z.infer<typeof statusSchema>> {
  const installed = parseVersion(currentVersion);
  if (!installed) return { status: "unavailable", currentVersion };
  const channel = installed[1]?.split(".")[0];
  const signal = AbortSignal.timeout(6000);
  let latest = currentVersion;
  for (let page = 1; ; page++) {
    const response = await fetch(`${releaseApi}?per_page=100&page=${page}`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Bestgen" },
      signal,
    });
    if (!response.ok) return { status: "unavailable", currentVersion };
    const releases = releaseSchema.array().parse(await response.json());
    for (const release of releases) {
      if (release.draft || !release.tag_name.startsWith("v")) continue;
      const version = release.tag_name.slice(1);
      const match = parseVersion(version);
      if (!match) continue;
      if ((release.prerelease || match[1]) && (!channel || match[1]?.split(".")[0] !== channel)) {
        continue;
      }
      const verified = [setupName, runtimeName].every((name) => {
        const files = release.assets.filter(
          (asset) => asset.name === name && asset.state === "uploaded",
        );
        const digest = files[0]?.digest;
        return (
          files.length === 1 && typeof digest === "string" && /^sha256:[a-f0-9]{64}$/i.test(digest)
        );
      });
      if (!verified) continue;
      if (Bun.semver.order(version, latest) === 1) latest = version;
    }
    if (!response.headers.get("link")?.includes('rel="next"')) break;
  }
  if (latest === currentVersion) return { status: "current", currentVersion };
  return {
    status: "available",
    currentVersion,
    version: latest,
    downloadUrl: `${releaseRepository}/releases/download/v${latest}/${setupName}`,
  };
}

const desktopUpdate = createRoute({
  method: "get",
  path: "/desktop/update",
  responses: {
    200: {
      description: "Доступное обновление настольного Bestgen",
      content: { "application/json": { schema: statusSchema } },
    },
  },
});

export function registerDesktopUpdateRoutes(api: OpenAPIHono) {
  api.openapi(desktopUpdate, async (context) => {
    context.header("Cache-Control", "no-store");
    const version = process.env.BESTGEN_INSTALLED_VERSION;
    if (!version) return context.json({ status: "disabled" } as const, 200);
    const result = await checkDesktopUpdate(version).catch(
      () => ({ status: "unavailable", currentVersion: version }) as const,
    );
    return context.json(result, 200);
  });
}
