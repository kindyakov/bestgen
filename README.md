# Bestgen

Локальная студия для создания видео на Windows.

## Запуск готовой сборки

Скачайте `Bestgen-windows-x64.zip` из [GitHub Releases](https://github.com/kindyakov/bestgen/releases)
и распакуйте архив. Откройте PowerShell в распакованной папке. Для первого запуска
нужны Bun версии из `package.json` и доступ к реестру npm.

```powershell
bun install --frozen-lockfile
bun scripts/start.ts
```

Откройте [Bestgen](http://127.0.0.1:3000/). API работает на `127.0.0.1:4310`.
Для экспорта MP4 добавьте FFmpeg в PATH или укажите папку с ним в
`BESTGEN_FFMPEG_DIR`. Для чата нужна локальная авторизация в выбранном CLI.
Настройки озвучки можно указать в `apps/server/.env.local`. См. [настройку RouterAI и PolzaAI](apps/studio/README.md#экспорт-и-озвучка).

## Сборка и выпуск

GitHub Actions на Windows устанавливает зависимости из `bun.lock`, запускает
`bun run verify` и собирает ZIP. Затем workflow извлекает ZIP в отдельную
папку и проверяет запуск API и студии, открытие проекта и получение превью.
Архив и контрольная сумма доступны в артефактах успешной сборки.

Тег версии вида `v0.1.0` публикует проверенный ZIP и SHA-256 в GitHub Releases.
Теги вида `v0.1.0-preview.1` публикуются как предварительные выпуски.
