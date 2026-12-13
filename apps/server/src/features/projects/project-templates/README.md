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

## Принадлежность клипов к сцене

Для самостоятельной сцены используйте `<section class="clip" data-bestgen-scene="Название" …>`. Вложенные клипы сдвигаются вместе с ней. Внутри вложенной композиции с `data-composition-id` сохраняется локальное время.

Если сцена состоит из нескольких соседних клипов, задайте им общий `data-bestgen-group`, уникальный для сцены. На одном клипе укажите начало и длительность всей сцены. В этом примере сцена занимает секунды 10–20, фон виден всё время, а формула появляется через две секунды и остаётся на экране шесть секунд.

```html
<div class="clip" data-bestgen-group="intro" data-bestgen-scene-start="10" data-bestgen-scene-duration="10"
     data-start="10" data-duration="10" data-track-index="0">Фон</div>
<p class="clip" data-bestgen-group="intro" data-start="12" data-duration="6" data-track-index="1">Формула</p>
```

В ответе `list_scenes` у формулы будет `offset: 2`. В HTML `data-start` отсчитывается от начала композиции. У клипов вложенной композиции в ответе есть поле `clock` с её идентификатором. При вставке или удалении сцен смещения сохраняются. Изменение длительности сцены растягивает или сокращает клипы, которые занимали всю сцену. Если новый конец обрежет отдельный клип, команда вернёт ошибку до записи. При копировании сцены замените ключ группы и идентификаторы клипов.

Размещайте независимые субтитры и звук вне сцены без её ключа группы. Дорожка и время показа не определяют принадлежность. При структурной правке Bestgen сохраняет ключи для распознанных старых шаблонов и закрепляет `data-hf-id` вложенных клипов.

Старые проекты без разметки сцен распознаются, если прямые дочерние элементы `section.clip` на одной дорожке непрерывно покрывают весь ролик в порядке HTML. При первой правке времени Bestgen закрепляет эти границы. Для других макетов указывайте принадлежность явно.

При синхронизации с озвучкой метка `data-bestgen-cue` на единственном слое во всю сцену задаёт начало сцены. Метка отдельного слоя в многослойной сцене управляет только этим слоем. Вложенные клипы следуют за родителем с учётом масштаба времени. Собственная метка задаёт абсолютное время, а `data-bestgen-pinned` сохраняет вручную заданный интервал. Если клип выходит за границы сцены, синхронизация останавливается до записи композиции.

## Стоп-кадры галереи

После правки исходников запустите студию командой `bun run dev`, затем выполните `bun scripts/update-template-previews.ts` из корня репозитория. Скрипт снимает оба формата в плеере Bestgen и сверяет исходники запущенной студии с текущей рабочей копией. Если студия работает на другом адресе, задайте `BESTGEN_TEST_STUDIO_URL`. Для уже установленного браузера можно задать `BESTGEN_TEST_BROWSER`.

Добавляйте изменившиеся WebP и `manifest.json` вместе с исходниками. Серверный тест сверяет контрольные суммы композиций и изображений.
