# Шаблоны из html-video

Bestgen адаптирует эти композиции для форматов 16:9 и 9:16. В папке каждого шаблона лежит один самостоятельный `index.html`. В портретной версии Bestgen меняет размеры и значение `data-format`, по которому CSS перестраивает композицию. При создании проекта этот HTML сохраняется в корень выбранной папки.

Исходник каждой композиции приведён в таблице. Код адаптаций распространяется по [Apache-2.0](html-video-LICENSE.txt). Копия лицензии и отметка об адаптации входят в HTML нового проекта.

| Папка               | Исходная композиция                                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `bold-signal`       | [Bold Signal](https://github.com/nexu-io/html-video/tree/ae9a8cd3a7ec07daaf36d91e5f8ae020f971b631/templates/frame-bold-signal)               |
| `light-leak-cinema` | [Light Leak Cinema](https://github.com/nexu-io/html-video/tree/ae9a8cd3a7ec07daaf36d91e5f8ae020f971b631/templates/frame-light-leak-cinema)   |
| `glitch-title`      | [Glitch Title](https://github.com/nexu-io/html-video/tree/ae9a8cd3a7ec07daaf36d91e5f8ae020f971b631/templates/frame-glitch-title)             |
| `liquid-hero`       | [Liquid Background Hero](https://github.com/nexu-io/html-video/tree/ae9a8cd3a7ec07daaf36d91e5f8ae020f971b631/templates/frame-liquid-bg-hero) |
| `editorial-chart`   | [NYT Data Chart](https://github.com/nexu-io/html-video/tree/ae9a8cd3a7ec07daaf36d91e5f8ae020f971b631/templates/frame-data-chart-nyt)         |
| `swiss-grid`        | [Swiss Grid](https://github.com/nexu-io/html-video/tree/ae9a8cd3a7ec07daaf36d91e5f8ae020f971b631/templates/frame-swiss-grid)                 |
| `bold-poster`       | [Bold Poster](https://github.com/nexu-io/html-video/tree/ae9a8cd3a7ec07daaf36d91e5f8ae020f971b631/templates/frame-bold-poster)               |
| `text-cursor`       | [Text + Cursor VFX](https://github.com/nexu-io/html-video/tree/ae9a8cd3a7ec07daaf36d91e5f8ae020f971b631/templates/vfx-text-cursor)           |
| `logo-outro`        | [Logo Outro Frame](https://github.com/nexu-io/html-video/tree/ae9a8cd3a7ec07daaf36d91e5f8ae020f971b631/templates/frame-logo-outro)           |

Bold Signal и Bold Poster восходят к пресетам Zara Zhang © 2025 из [frontend-slides](https://github.com/zarazhangrui/frontend-slides), MIT.
Swiss Grid основан на [примере из реестра HyperFrames](https://github.com/heygen-com/hyperframes/tree/main/registry/examples/swiss-grid), Apache-2.0.

## Стоп-кадры галереи

После правки исходников запустите студию командой `bun run dev`, затем выполните `bun scripts/update-template-previews.ts` из корня репозитория. Скрипт снимает оба формата в плеере Bestgen и сверяет исходники запущенной студии с текущей рабочей копией. Если студия работает на другом адресе, задайте `BESTGEN_TEST_STUDIO_URL`. Для уже установленного браузера можно задать `BESTGEN_TEST_BROWSER`.

Добавляйте изменившиеся WebP и `manifest.json` вместе с исходниками. Серверный тест сверяет контрольные суммы композиций и изображений.
