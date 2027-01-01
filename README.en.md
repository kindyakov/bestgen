[Русский](README.ru.md) · [Contributing](CONTRIBUTING.md) · [Roadmap](ROADMAP.md) · [Security](SECURITY.md) · [MPL 2.0](LICENSE)

# Bestgen

![Bestgen cover with its signature mark and lime diagonals](docs/images/bestgen-cover.png)

Bestgen is a video studio for Windows. Start with a script, edit scenes and audio on the timeline, then export an MP4. Projects live in ordinary folders on your computer. Keep several versions together, such as a landscape video for a presentation and a portrait cut for mobile.

[**Download for Windows x64**](https://github.com/kindyakov/bestgen/releases) · [First video](#make-your-first-video) · [Installation](#run-a-windows-release) · [Development](#run-from-source)

![Bestgen in dark mode with three project variants, a chart preview, the timeline and agent chat](docs/images/preview.png)

## Make your first video

### 1. Choose a format and template

On the start screen, choose **16:9** for landscape or **9:16** for portrait. Click **Выбрать шаблон** (Choose template). To recreate the example above, open **Линейный график** (Line chart), edit the title and data, preview the animation and click **Использовать шаблон** (Use template).

Click **Выбрать папку** (Choose folder) and select an empty folder. Bestgen creates the composition and project documents there. To resume an existing project, open the folder containing its `index.html`.

![Portrait templates for titles, charts and typography in the Bestgen gallery](docs/images/templates.png)

### 2. Edit a scene

- **In the preview**, double-click text to edit it. Press **Ctrl + Enter** to save or **Esc** to cancel. Use **Править кадр** (Edit frame) to select an element.
- **On the timeline**, select a clip and open **Свойства** (Properties). Set the start time and duration in seconds, then click **Применить** (Apply).
- **In chat**, select a clip and click **Править эту сцену** (Edit this scene). Try asking “Reveal each chart label in sequence. Keep the title and the scene duration.” Review the result in the preview. You can undo the entire agent edit.

For chat, install [Codex or Claude Code](apps/studio/README.md#чат-и-библиотека) separately and sign in to the CLI. Under **Файлы проекта** (Project files), write your script in `scenario.md` and describe the visual style in `design.md`. Use **Библиотека** (Library) to reuse assets across projects.

### 3. Compare variants

Click **+ Новый вариант** (New variant) in the header and choose a name, format and template. The portrait version below uses **Швейцарская сетка** (Swiss grid). To try a change while keeping the current edit, hover over a tab and choose **… → Дублировать** (Duplicate).

Each variant has its own timeline, narration script, voice track and chat. A check mark identifies the open variant. Scroll through tabs using the arrows, dragging or **Shift + mouse wheel**.

![Bestgen in light mode with a portrait variant selected and clip properties open above the timeline](docs/images/timeline.png)

### 4. Add narration and export

Open **Файлы проекта** (Project files) and select `narration.md`. Import a WAV or MP3 recording, or save your narration script and click **Озвучить текст** (Generate speech). For synthesis, select RouterAI or PolzaAI, enter your API key and choose a voice under **Настройки → Озвучка** (Settings → Voice-over). [Voice-over setup in Russian](apps/studio/README.md#экспорт-и-озвучка)

Select the version you want, play it back to check narration timing and click **Экспорт MP4** (Export MP4). Rendering runs on your computer.

## Run a Windows release

Choose a release and download `Bestgen-windows-x64-setup.exe` from **Assets**. [Official Bestgen releases on GitHub](https://github.com/kindyakov/bestgen/releases)

<details>
<summary>Verify the installer in PowerShell</summary>

SmartScreen may display “Unknown publisher” for unsigned preview releases. To verify the download, open PowerShell in the folder containing the installer and run the command below. Compare `Hash` with the first value in `Bestgen-windows-x64-setup.exe.sha256` from the same release.

```powershell
Get-FileHash -LiteralPath .\Bestgen-windows-x64-setup.exe -Algorithm SHA256
```

For releases with a GitHub attestation, use the GitHub CLI to verify that the Bestgen workflow built the installer.

```powershell
gh attestation verify .\Bestgen-windows-x64-setup.exe --repo kindyakov/bestgen --signer-workflow kindyakov/bestgen/.github/workflows/windows.yml
```

</details>

Run the verified installer and open Bestgen from the Start menu. Setup needs an internet connection to download Bun, FFmpeg, FFprobe and the rendering browser from that release.

To update Bestgen, click **Обновить** (Update) in the startup notification or Settings. You can keep working during the download. Save changes, let any export finish and click **Установить и перезапустить** (Install and restart). Bestgen reopens from the same folder. Users on preview.8 or earlier need to run the new installer once to get in-app updates.

### Run from the ZIP

Download `Bestgen-windows-x64.zip` from the release, extract it and open PowerShell in the extracted folder. Install the Bun version specified in the archive’s `package.json`. The first launch requires access to the npm registry.

```powershell
bun install --frozen-lockfile
bun scripts/start.ts
```

Open the [local studio](http://127.0.0.1:3030/). The API listens on `127.0.0.1:4310`. For MP4 export, add FFmpeg and FFprobe to `PATH` or set `BESTGEN_FFMPEG_DIR` to their folder.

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

<details>
<summary>Installer builds, Windows checks and publishing to GitHub Releases</summary>

Windows CI installs dependencies from `bun.lock`, runs `bun run verify` and builds the ZIP. It extracts the archive into a separate folder and checks API and studio startup, project opening and preview generation. Successful builds provide the archive and checksum as workflow artifacts.

To build the desktop installer on Windows x64, install the pinned Bun version, Rust with the `x86_64-pc-windows-msvc` target and Microsoft C++ Build Tools, then run `bun scripts/package-desktop.ts`. The script checks project opening, preview, file upload and MP4 export with narration, then writes the installer and `Bestgen-windows-x64-runtime.tar.gz` to `release`. Run `bun .github/scripts/test-desktop-installer.ts` in a Windows profile without Bestgen to verify download, update and launch. Windows CI tests the installer with files downloaded from a draft release, publishes the release and repeats the test using its public URL.

Run `bun .github/scripts/test-desktop-installer.ts --update` in a clean Windows profile for the end-to-end update test. If you set `BESTGEN_DESKTOP_VERSION` when packaging, use the same value for the test. It builds a lower-version launcher from the current source, serves the release files locally, and clicks the update and restart buttons in WebView2. After restart it verifies the version, installation path, project files and settings. Windows CI runs this check before publishing.

To run locally, close Bestgen and use `bun run test:update:windows` with PowerShell 7.2 or newer, the Windows build tools, WebView2 and NSIS 3. Set `BESTGEN_MAKENSIS` to the full path of `makensis.exe` if installed outside `%LOCALAPPDATA%\tauri\NSIS-3.13`. The command builds Studio from this checkout, takes Chrome and FFmpeg from the SHA-256 verified preview.8 archive and tests an update in a temporary directory. The test NSIS runs the production installation hooks without registering an installation. Tools and Cargo builds are cached under `%LOCALAPPDATA%\BestgenTestCache\update`.

To reuse a built runtime, append `-RuntimeArchive <path> -RuntimeSha256 <SHA-256>`. This tests Studio and the server from that archive. Use `-ProbeFailure` to fail intentionally at the first download checkpoint. Failure diagnostics go to `release/update-diagnostics/` and are retained for seven days in Windows CI.

Version tags such as `v0.1.0` publish release assets and SHA-256 checksums to GitHub Releases. Tags such as `v0.1.0-preview.1` mark prereleases.

</details>

## License

Original Bestgen source code is covered by the [Mozilla Public License 2.0](LICENSE), except where otherwise indicated. This grant excludes third-party material, trademarks, branding and media assets. See [Third-party notices](THIRD_PARTY_NOTICES.md).

> This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not distributed with this file, You can obtain one at http://mozilla.org/MPL/2.0/.
