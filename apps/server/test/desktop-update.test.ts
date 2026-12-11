import { expect, spyOn, test } from "bun:test";
import { api } from "../src/api";

test("desktop updates select an installable release in the installed channel", async () => {
  const previous = process.env.BESTGEN_INSTALLED_VERSION;
  const digest = "sha256:" + "a".repeat(64);
  const setup = { name: "Bestgen-windows-x64-setup.exe", state: "uploaded", digest };
  const runtime = { name: "Bestgen-windows-x64-runtime.tar.gz", state: "uploaded", digest };
  const release = (tag: string) => ({
    tag_name: tag,
    draft: false,
    prerelease: tag.includes("-"),
    assets: [setup, runtime],
  });
  let releases = [
    release("v0.1.0-preview.9"),
    release("v0.1.0-preview.10"),
    { ...release("v0.1.0-preview.12"), assets: [setup] },
    { ...release("v0.1.0-preview.13"), draft: true },
    release("v0.1.0-beta.20"),
    { ...release("v0.1.0-preview.14"), assets: [{ ...setup, state: "starter" }, runtime] },
    release("v0.1.0-preview.015"),
    { ...release("v0.1.0-preview.16"), assets: [setup, { ...runtime, digest: null }] },
    { ...release("v0.1.0-preview.17"), assets: [{ ...setup, digest: undefined }, runtime] },
    { ...release("v0.1.0-preview.18"), assets: [setup, { ...runtime, digest: "sha256:abc" }] },
    { ...release("v0.1.0-preview.19"), assets: [setup, setup, runtime] },
  ];
  let olderReleases: ReturnType<typeof release>[] = [];
  let offline = false;
  const github = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (address: RequestInfo | URL) => {
        if (offline) throw new Error("offline");
        const url = new URL(String(address));
        expect(url.origin + url.pathname).toBe(
          "https://api.github.com/repos/kindyakov/bestgen/releases",
        );
        if (url.searchParams.get("page") === "2") return Response.json(olderReleases);
        return Response.json(releases, {
          headers: olderReleases.length
            ? {
                link: '<https://api.github.com/repos/kindyakov/bestgen/releases?per_page=100&page=2>; rel="next"',
              }
            : undefined,
        });
      },
      { preconnect: fetch.preconnect },
    ),
  );
  const check = async () => {
    const response = await api.request("/desktop/update");
    expect(response.status).toBe(200);
    return response.json();
  };
  try {
    delete process.env.BESTGEN_INSTALLED_VERSION;
    expect(await check()).toEqual({ status: "disabled" });
    expect(github).not.toHaveBeenCalled();

    process.env.BESTGEN_INSTALLED_VERSION = "0.1.0-preview.5";
    expect(await check()).toEqual({
      status: "available",
      currentVersion: "0.1.0-preview.5",
      version: "0.1.0-preview.10",
      downloadUrl:
        "https://github.com/kindyakov/bestgen/releases/download/v0.1.0-preview.10/Bestgen-windows-x64-setup.exe",
    });

    releases = [...releases, release("v0.1.0")];
    expect(await check()).toMatchObject({ status: "available", version: "0.1.0" });

    process.env.BESTGEN_INSTALLED_VERSION = "0.1.0";
    releases = [
      ...releases,
      { ...release("v0.4.0"), assets: [setup] },
      { ...release("v0.3.0"), draft: true },
      release("v0.5.0-preview.1"),
      release("v0.1.1"),
    ];
    olderReleases = [release("v0.2.0")];
    expect(await check()).toMatchObject({
      status: "available",
      version: "0.2.0",
      downloadUrl:
        "https://github.com/kindyakov/bestgen/releases/download/v0.2.0/Bestgen-windows-x64-setup.exe",
    });
    process.env.BESTGEN_INSTALLED_VERSION = "0.2.0";
    expect(await check()).toEqual({ status: "current", currentVersion: "0.2.0" });

    offline = true;
    expect(await check()).toEqual({ status: "unavailable", currentVersion: "0.2.0" });
  } finally {
    github.mockRestore();
    if (previous === undefined) delete process.env.BESTGEN_INSTALLED_VERSION;
    else process.env.BESTGEN_INSTALLED_VERSION = previous;
  }
});
