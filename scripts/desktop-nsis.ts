import { createHash } from "node:crypto";
import { join } from "node:path";

const templateUrl =
  "https://raw.githubusercontent.com/tauri-apps/tauri/tauri-bundler-v2.11.0/crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi";
const templateSha256 = "c9de2fe1eb581c8a0b23efb1d9eae010a1b8f5b559db19c93de1abd802b6a551";

export async function writeDesktopNsisTemplate(stage: string) {
  const response = await fetch(templateUrl, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Не удалось загрузить шаблон NSIS. HTTP ${response.status}.`);
  const source = await response.text();
  if (createHash("sha256").update(source).digest("hex") !== templateSha256) {
    throw new Error("Контрольная сумма шаблона NSIS не совпала.");
  }
  // Keep the installed version in place until the downloaded replacement is ready.
  const template = source
    .replace("Page custom PageReinstall PageLeaveReinstall", "")
    .replace("Function .onInit\n", "Function .onInit\n  !insertmacro BestgenLockInstallation\n")
    .replace("Function un.onInit\n", "Function un.onInit\n  !insertmacro BestgenLockInstallation\n")
    .replace('File "${MAINBINARYSRCPATH}"', "!insertmacro BestgenInstallPayload");
  const path = join(stage, "installer.nsi");
  await Bun.write(path, template);
  return path;
}
