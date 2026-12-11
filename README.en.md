[Русский](README.md) · **English**

# Bestgen

![Bestgen cover with its signature mark and lime diagonals](docs/images/bestgen-cover.png)

Bestgen is a local video studio for Windows. Start with a project folder, describe the script and visual style, review the edit on the timeline and export an MP4. Codex and Claude Code can edit the composition through the studio chat.

![Bestgen preview showing a video frame and playback controls](docs/images/preview.png)

## Run a Windows release

Choose a release and download `Bestgen-windows-x64-setup.exe` from **Assets**. [Official Bestgen releases on GitHub](https://github.com/kindyakov/bestgen/releases)

SmartScreen may display “Unknown publisher” for unsigned preview releases. To verify the download, open PowerShell in the folder containing the installer and run the command below. Compare `Hash` with the first value in `Bestgen-windows-x64-setup.exe.sha256` from the same release.

```powershell
Get-FileHash -LiteralPath .\Bestgen-windows-x64-setup.exe -Algorithm SHA256
```

For releases with a GitHub attestation, use the GitHub CLI to verify that the Bestgen workflow built the installer.

```powershell
gh attestation verify .\Bestgen-windows-x64-setup.exe --repo kindyakov/bestgen --signer-workflow kindyakov/bestgen/.github/workflows/windows.yml
```

Run the verified installer and open Bestgen from the Start menu. Setup needs an internet connection to download Bun, FFmpeg, FFprobe and the rendering browser from that release.

To update Bestgen, click **Обновить** (Update) in the startup notification or Settings. You can keep working during the download. Save changes, let any export finish and click **Установить и перезапустить** (Install and restart). Bestgen reopens from the same folder. Users on preview.8 or earlier need to run the new installer once to get in-app updates.

### Run from the ZIP

Download `Bestgen-windows-x64.zip` from the release, extract it and open PowerShell in the extracted folder. Install the Bun version specified in the archive’s `package.json`. The first launch requires access to the npm registry.

```powershell
bun install --frozen-lockfile
bun scripts/start.ts
```

Open the [local studio](http://127.0.0.1:3030/). The API listens on `127.0.0.1:4310`. For MP4 export, add FFmpeg and FFprobe to `PATH` or set `BESTGEN_FFMPEG_DIR` to their folder.

## Make your first video

The controls below use their Russian labels so you can find them in the studio.

1. Click **Выбрать папку** (Choose folder). Select an empty folder to create a starter composition, or open a project folder containing an existing `index.html`.
2. Open **Файлы проекта** (Project files) to set the script and visual style. To edit through chat, install Codex or Claude Code separately, sign in to its CLI, then describe a change and review the updated preview.
3. For voice-over, open `narration.md`. Import a WAV or MP3 recording, or save your narration text and click **Озвучить текст** (Generate speech). For synthesis, first select RouterAI or PolzaAI, enter your API key and choose a voice under **Настройки → Озвучка** (Settings → Voice-over). Server-side provider settings can also be supplied in `apps/server/.env.local`.
4. Play the video, check the timing of the clips, then click **Экспорт MP4** (Export MP4).

![Bestgen timeline showing narration clips and their timing](docs/images/timeline.png)

## Run from source

Install Git and Bun 1.4.5 on Windows, then run these commands in PowerShell.

```powershell
git clone https://github.com/kindyakov/bestgen.git
cd bestgen
bun install --frozen-lockfile
bun run dev
```

Open the [local studio](http://127.0.0.1:3030/). The [studio guide](apps/studio/README.md), [architecture](docs/architecture.md), [glossary](GLOSSARY.md) and [issue tracker guide](docs/agents/issue-tracker.md) are available in Russian.

## Build and release

Windows CI installs dependencies from `bun.lock`, runs `bun run verify` and builds the ZIP. It extracts the archive into a separate folder and checks API and studio startup, project opening and preview generation. Successful builds provide the archive and checksum as workflow artifacts.

To build the desktop installer on Windows x64, install the pinned Bun version, Rust with the `x86_64-pc-windows-msvc` target and Microsoft C++ Build Tools, then run `bun scripts/package-desktop.ts`. The script checks project opening, preview, file upload and MP4 export with narration, then writes the installer and `Bestgen-windows-x64-runtime.tar.gz` to `release`. Run `bun .github/scripts/test-desktop-installer.ts` in a Windows profile without Bestgen to verify download, update and launch. Windows CI tests the installer with files downloaded from a draft release, publishes the release and repeats the test using its public URL.

Run `bun .github/scripts/test-desktop-installer.ts --update` in a clean Windows profile for the end-to-end update test. If you set `BESTGEN_DESKTOP_VERSION` when packaging, use the same value for the test. It builds a lower-version launcher from the current source, serves the release files locally, and clicks the update and restart buttons in WebView2. After restart it verifies the version, installation path, project files and settings. Windows CI runs this check before publishing.

To run locally, close Bestgen and use `bun run test:update:windows` with PowerShell 7.2 or newer, the Windows build tools, WebView2 and NSIS 3. Set `BESTGEN_MAKENSIS` to the full path of `makensis.exe` if installed outside `%LOCALAPPDATA%\tauri\NSIS-3.13`. The command builds Studio from this checkout, takes Chrome and FFmpeg from the SHA-256 verified preview.8 archive and tests an update in a temporary directory. The test NSIS runs the production installation hooks without registering an installation. Tools and Cargo builds are cached under `%LOCALAPPDATA%\BestgenTestCache\update`.

To reuse a built runtime, append `-RuntimeArchive <path> -RuntimeSha256 <SHA-256>`. This tests Studio and the server from that archive. Use `-ProbeFailure` to fail intentionally at the first download checkpoint. Failure diagnostics go to `release/update-diagnostics/` and are retained for seven days in Windows CI.

Version tags such as `v0.1.0` publish release assets and SHA-256 checksums to GitHub Releases. Tags such as `v0.1.0-preview.1` mark prereleases.
