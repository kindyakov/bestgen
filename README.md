**Русский** · [English](README.en.md)

# Bestgen

![Обложка Bestgen с фирменным знаком и лаймовыми диагоналями](docs/images/bestgen-cover.png)

Bestgen — локальная видеостудия для Windows. Откройте папку проекта, задайте сценарий и стиль ролика, просмотрите монтаж на таймлайне и экспортируйте MP4. С композицией можно работать вместе с Codex или Claude Code в чате студии.

![Предпросмотр ролика в Bestgen с управлением воспроизведением](docs/images/preview.png)

## Запуск готовой сборки

Выберите выпуск и скачайте `Bestgen-windows-x64-setup.exe` из раздела **Assets**. [Официальные выпуски Bestgen на GitHub](https://github.com/kindyakov/bestgen/releases)

SmartScreen может показывать «Неизвестный издатель» для предварительных выпусков без цифровой подписи. Чтобы проверить скачанный файл, откройте PowerShell в папке с установщиком и выполните команду. Сравните значение `Hash` с первым значением в файле `Bestgen-windows-x64-setup.exe.sha256` из того же выпуска.

```powershell
Get-FileHash -LiteralPath .\Bestgen-windows-x64-setup.exe -Algorithm SHA256
```

Если для выпуска есть аттестация GitHub, проверьте через GitHub CLI, что установщик собран workflow Bestgen.

```powershell
gh attestation verify .\Bestgen-windows-x64-setup.exe --repo kindyakov/bestgen --signer-workflow kindyakov/bestgen/.github/workflows/windows.yml
```

Запустите проверенный установщик и откройте Bestgen из меню «Пуск». Во время установки нужен интернет. Установщик сам скачает из выбранного выпуска комплект с Bun, FFmpeg, FFprobe и браузером для рендера. Для обновления запустите установщик новой версии.

Для чата установите Codex или Claude Code отдельно и войдите в аккаунт. Установщик Bestgen не включает эти CLI. Ключ облачной озвучки вводится в настройках Bestgen. [Чат и озвучка](apps/studio/README.md#экспорт-и-озвучка)

### Запуск из ZIP

Скачайте `Bestgen-windows-x64.zip` из [GitHub Releases](https://github.com/kindyakov/bestgen/releases)
и распакуйте архив. Откройте PowerShell в распакованной папке. Для первого запуска
нужны Bun версии из `package.json` и доступ к реестру npm.

```powershell
bun install --frozen-lockfile
bun scripts/start.ts
```

Откройте [Bestgen](http://127.0.0.1:3030/). API работает на `127.0.0.1:4310`.
Для экспорта MP4 добавьте FFmpeg в PATH или укажите папку с ним в
`BESTGEN_FFMPEG_DIR`. Для чата нужна локальная авторизация в выбранном CLI.
Настройки озвучки можно указать в `apps/server/.env.local`. См. [настройку RouterAI и PolzaAI](apps/studio/README.md#экспорт-и-озвучка).

## Первый ролик

1. Нажмите **«Выбрать папку»**. В пустой папке Bestgen создаст стартовую композицию. Чтобы продолжить работу, выберите папку с существующим `index.html`.
2. Откройте **«Файлы проекта»** и задайте сценарий и стиль ролика. Если используете чат, попросите агента внести конкретную правку и проверьте результат в предпросмотре.
3. Для закадровой речи откройте `narration.md`. Импортируйте готовую запись WAV или MP3 либо сохраните текст диктора и нажмите **«Озвучить текст»**. Для синтеза выберите провайдера и голос в **«Настройки» → «Озвучка»**.
4. Воспроизведите ролик, проверьте расположение клипов на таймлайне и нажмите **«Экспорт MP4»**.

![Таймлайн Bestgen с клипами озвучки и шкалой времени](docs/images/timeline.png)

## Запуск из исходников

В Windows установите Git и Bun 1.4.5. В PowerShell выполните

```powershell
git clone https://github.com/kindyakov/bestgen.git
cd bestgen
bun install --frozen-lockfile
bun run dev
```

Откройте [локальную студию](http://127.0.0.1:3030/). Подробности о предпросмотре, настройке чата, озвучке и диагностике собраны в [руководстве студии](apps/studio/README.md). Для работы с кодом см. [архитектуру](docs/architecture.md), [словарь проекта](GLOSSARY.md) и [правила ведения задач](docs/agents/issue-tracker.md).

## Сборка и выпуск

GitHub Actions на Windows устанавливает зависимости из `bun.lock`, запускает
`bun run verify` и собирает ZIP. Затем workflow извлекает ZIP в отдельную
папку и проверяет запуск API и студии, открытие проекта и получение превью.
Архив и контрольная сумма доступны в артефактах успешной сборки.

Настольный установщик собирается на Windows x64 командой `bun scripts/package-desktop.ts`. Для сборки нужны Bun из `package.json`, Rust с целью `x86_64-pc-windows-msvc` и Microsoft C++ Build Tools. Команда проверяет открытие проекта, превью, загрузку файла и экспорт MP4 с озвучкой, затем сохраняет в `release` установщик и архив `Bestgen-windows-x64-runtime.tar.gz`. Команда `bun .github/scripts/test-desktop-installer.ts` проверяет скачивание, обновление и запуск в профиле Windows без установленного Bestgen. Windows CI проверяет установку на файлах, скачанных из черновика выпуска, публикует выпуск и повторяет проверку по публичному адресу.

Тег версии вида `v0.1.0` публикует установщик, ZIP и их SHA-256 в GitHub Releases.
Теги вида `v0.1.0-preview.1` публикуются как предварительные выпуски.
