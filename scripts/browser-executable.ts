import { join } from "node:path";

export async function browserExecutable() {
  const override = process.env.BESTGEN_TEST_BROWSER;
  const candidates = override
    ? [override]
    : process.platform === "win32"
      ? [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA]
          .filter((directory): directory is string => Boolean(directory))
          .flatMap((directory) => [
            join(directory, "Microsoft", "Edge", "Application", "msedge.exe"),
            join(directory, "Google", "Chrome", "Application", "chrome.exe"),
          ])
      : [
          "/usr/bin/chromium",
          "/usr/bin/google-chrome",
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        ];
  for (const candidate of candidates) {
    if (await Bun.file(candidate).exists()) return candidate;
  }
  throw new Error(
    "Укажите путь к Chromium, Chrome, Edge или Яндекс Браузеру в BESTGEN_TEST_BROWSER.",
  );
}
