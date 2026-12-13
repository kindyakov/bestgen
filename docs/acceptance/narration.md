# Приёмка озвучки Bestgen

Спецификация и результаты этапов зафиксированы в [#19](https://github.com/kindyakov/bestgen/issues/19). Эта матрица отвечает на [задачу #28](https://github.com/kindyakov/bestgen/issues/28). Путь автора описан в [руководстве Studio](../../apps/studio/narration.md).

Проверки на `ad78c04` включали production-сборку, архитектурный тест, проверку типов, линтер, форматирование, полный browser suite в Chrome и серверный набор. Из 128 серверных тестов 124 прошли сразу, четыре экспорта получили `EPERM` при обращении к кешу. После предоставления доступа эти четыре теста прошли. На отдельных тестовых HTML StaticGuard предупреждал об отсутствии `window.__timelines`. Экспорт завершался, а FFprobe подтвердил наличие аудио и видео. [Отчёт интеграции #27](https://github.com/kindyakov/bestgen/issues/27)

Проверки интерфейса выполнялись в собранной Studio с браузерными фикстурами. Контрактные и серверные тесты перехватывают запросы к провайдерам, моделируют ошибки и считают обращения. MP4-тесты запускают локальные Chrome, HyperFrames и FFmpeg. Все ключи фиктивные, состояние и проекты временные. Живой Gemini, в том числе качество русской речи, голосов, диалога и меток от Gemini Transcribe, остался вне фактического прогона без разрешённых платных вызовов.

На этапе #28 отдельно прошли два старых проекта и новый тест ручного импорта, 15 тестов окружения и каталога, восемь тестов чата, диалогов и вариантов, повторное распознавание с журналом, короткий MP4 после перезапуска и повторный экспорт Gemini. Проверки типов, линтер и форматирование прошли на изменённом наборе.

## Шестнадцать сценариев #19

| № | Сценарий | Результат и доказательство |
| --- | --- | --- |
| 1 | Подключить Gemini и проверить ключ без синтеза | Прошёл. Браузер проверяет сохранение и подключение, API проверяет авторизацию без обращения к синтезу. [Studio](../../tests/browser/narration/settings.ts) · [API](../../apps/server/test/narration-gemini.test.ts) |
| 2 | Выбрать модель и сравнить голоса | Прошёл. Выбор из каталога, русские описания, ручные идентификаторы, подтверждение квоты и локальный повтор образца. Контракт кеша проверяет один запрос на создание и повтор. Оценка и синтез делят 90 символов на два запроса при лимите модели 50 символов. [Studio](../../tests/browser/narration/settings.ts) · [Образец](../../apps/server/test/narration-sample.test.ts) · [Каталог](../../apps/server/test/narration-provider-contract.test.ts) · [Лимит модели](../../apps/server/test/narration-jobs/planning.test.ts) |
| 3 | Получить русскую речь с инструкцией | Контракт прошёл. В запросе кириллица передаётся как реплика, инструкция как отдельная аннотация. Контролируемый PCM преобразуется в WAV. [Gemini API](../../apps/server/test/narration-gemini.test.ts) |
| 4 | Получить синхронизированный MP4 только с ключом Gemini | Прошёл. Синтез и пословные метки получены через контролируемый транспорт Google, реальные кадры и аудиопоток проверены в MP4. [Gemini MP4](../../apps/server/test/narration-gemini-export.test.ts) |
| 5 | Создать агентом диалог двух дикторов | Прошёл. Два встроенных голоса, произношение и инструкции по репликам отправлены одним запросом, авторские настройки сохранены. [Чат](../../apps/server/test/agent-narration.test.ts) · [Диалог](../../apps/server/test/narration-dialogue.test.ts) |
| 6 | Развести голоса двух вариантов | Прошёл. Вариант фиксирует свой выбор и возвращается к актуальным настройкам Studio. Дубликат и перенос сохраняют параметры исполнения и WAV. [Studio](../../tests/browser/narration/settings.ts) · [Вариант](../../apps/server/test/narration-variant.test.ts) |
| 7 | Собрать длинную лекцию из фрагментов | Прошёл. После 60 контролируемых запросов процесс остановлен во время записи частичного WAV. Новый процесс продолжает сборку из сохранённых дублей. WAV и MP4 длительностью 3 600 с получены при нуле повторных обращений к провайдеру. [Часовой тест](../../apps/server/test/narration-job-export.test.ts) |
| 8 | Исправить абзац с сохранением остальных записей | Прошёл. Прогон с исправлением второго абзаца повторно использует первый и третий дубли, синтезируется только средний. [Studio](../../tests/browser/narration/fragments.ts) · [Чат](../../apps/server/test/agent-narration.test.ts) · [Дубли](../../apps/server/test/narration-jobs/takes.test.ts) |
| 9 | Создать и выбрать дубль | Прошёл. Новый дубль доступен до публикации сборки, выбор и сборка используют имеющийся звук. Длительность и активный дубль обновляются после применения. [Studio](../../tests/browser/narration/fragments.ts) · [Дубли](../../apps/server/test/narration-jobs/takes.test.ts) |
| 10 | Отменить и продолжить после рестарта без потери готового | Прошёл. После остановки сохраняются оплаченные ответы. Два процесса воспроизводят сбой второго фрагмента, запрашивают только недостающий фрагмент и экспортируют MP4. [Studio](../../tests/browser/narration/recovery.ts) · [Прерывание](../../apps/server/test/narration-fragments.test.ts) · [MP4](../../apps/server/test/narration-job-export.test.ts) |
| 11 | Сохранить прежнюю озвучку при ошибке API | Прошёл. Отклонение запроса среднего фрагмента сохраняет опубликованное аудио. Ошибка распознавания сохраняет подготовленный WAV и исходную композицию. [Фрагменты](../../apps/server/test/narration-jobs/takes.test.ts) · [Распознавание](../../apps/server/test/narration-gemini.test.ts) |
| 12 | Повторить экспорт без синтеза | Прошёл. Повторный запрос возвращает тот же скачиваемый MP4 побайтно. Он содержит аудио и видео, счётчик запросов синтеза остаётся прежним. При параллельном запуске с часовым тестом короткий экспорт превысил 60 с. Отдельный прогон завершился за 25 с. [Gemini MP4](../../apps/server/test/narration-gemini-export.test.ts) |
| 13 | Проверить паузы и произношение | Прошёл. В 1,5 с тишины при 24 кГц помещаются 36 000 нулевых отсчётов. Словарь влияет на произносимый текст, вставка паузы и изменение скорости переиспользуют запись. [Studio](../../tests/browser/narration/assembly.ts) · [Аудио](../../apps/server/test/narration-assembly-wave.test.ts) · [Словарь](../../apps/server/test/narration-jobs/takes.test.ts) |
| 14 | Обновить монтаж после смены длительности | Прошёл. Удлинение среднего дубля сдвигает соседнюю склейку и сохраняет закреплённую позицию. Проверены конфликт, неоднозначная фраза, версии меток на одном WAV, отмена и кадры на 3,1 и 4,1 с в MP4 длиной 4,5 с. [Монтаж](../../apps/server/test/narration-jobs/timing.test.ts) · [Отмена](../../apps/server/test/agent-chat-narration-cues.test.ts) · [MP4](../../apps/server/test/narration-gemini-export.test.ts) |
| 15 | Открыть и экспортировать старые проекты RouterAI и PolzaAI | Прошёл. Два старых проекта без новых метаданных открылись и экспортировали исходный звук с нулём запросов. Переозвучка в каждом потребовала один контролируемый запрос. Отдельно импортированный WAV побайтно сохранился после переноса и экспортировался в MP4 без провайдера. [Совместимость](../../apps/server/test/narration-legacy-export.test.ts) |
| 16 | Проверить отсутствие секретов в проекте, ответах агенту и логах | Прошёл. Тесты сверяют переносимые файлы, ответы агента и настройки. Ошибка провайдера с фиктивным ключом не раскрывает его в ответе и выводе дочернего API с включённым логированием. [Перенос](../../apps/server/test/narration-variant.test.ts) · [Чат](../../apps/server/test/agent-voice.test.ts) · [Журнал](../../apps/server/test/narration-gemini.test.ts) |

## Семь регрессий

| № | Регрессия | Результат и доказательство |
| --- | --- | --- |
| 1 | Окружение дочерних процессов | 15 тестов окружения и каталога прошли. Тестовые ключи всех трёх провайдеров доступны доверенному API, исключены у Next.js, WorkerDeck, каталога, проверок CLI и песочницы, рендера, FFmpeg и FFprobe. [Запуск](../../tests/start-env.test.ts) · [Дочерние процессы](../../tests/child-process-env.test.ts) · [WorkerDeck](../../tests/gateway-env.test.ts) · [Каталог](../../apps/server/test/codex-catalog.test.ts) |
| 2 | Часовая дорожка, память и MP4 | Часовой WAV после повторного открытия имеет 172 800 044 байта, PCM 16 бит, 24 кГц, моно. При измерении #24 пиковый RSS Bun составил 43,17 МиБ для 15 минут и 44,40 МиБ для 60 минут. В повторном замере командой ниже максимумы RSS составили 45,20 МиБ при сборке 15 минут за 14,91 с и 56,61 МиБ при сборке 60 минут за 36,39 с. Частота выборок 50 мс. Замер относится к процессу Bun, без учёта дочерних процессов FFmpeg. Из собранного WAV также получен отдельный контрольный MP4 через FFmpeg, оба потока длиной 3 600 с, последние 10 секунд декодируются. Первый экспорт через Studio в обычном Chrome дошёл до захвата кадров и превысил восьмиминутный лимит. При повторе с комплектным Chrome Headless Shell, BeginFrame и четырьмя воркерами весь сценарий прошёл за 85,75 с. Штатный экспорт Studio вернул MP4 с аудио и видео по 3 600 с при одном кадре в секунду, после повторного открытия запросов к провайдеру не было. Повторный тест прервал процесс после записи 1 440 044 байт частичного WAV. После запуска сохранились ID задания и 60 дублей, синтез не повторялся. Штатный экспорт по завершении восстановления подтвердил 3 600 с у обоих потоков при одном кадре в секунду. Весь прогон занял 94,44 с. [Часовой тест](../../apps/server/test/narration-job-export.test.ts) · [Результаты #24](https://github.com/kindyakov/bestgen/issues/24) |
| 3 | Авария при неопределённом списании в редакторе и чате | Прошёл. Принятый запрос с неизвестным результатом не повторяется после перезапуска или следующей команды. Повтор в Studio требует отдельного подтверждения, состояние и исходные параметры сохраняются. [Перезапуск](../../apps/server/test/narration-fragments.test.ts) · [Редактор](../../apps/server/test/narration-jobs/recovery.test.ts) · [Чат](../../apps/server/test/agent-chat-narration-recovery.test.ts) · [Диалог](../../apps/server/test/narration-dialogue.test.ts) |
| 4 | Дубль до публикации и после общей отмены | Прошёл. Прерывание с сохранённым исполнением и отмена опубликованной правки оставляют дубль доступным в исходном варианте после следующей команды и рестарта. Предыдущий монтаж и связанные метки сохраняются или восстанавливаются. Два одновременных открытия проекта после частичной записи файлов возвращают прежний словарь, композицию и указатель отмены. Если другой процесс ещё сохраняет данные, открытие ждёт завершения записи. Правка с некорректными настройками или ссылкой на отсутствующий дубль отклоняется целиком. [Дубли](../../apps/server/test/agent-chat-narration-takes.test.ts) · [Метки](../../apps/server/test/agent-chat-narration-cues.test.ts) · [Защита поздней правки](../../apps/server/test/agent-chat-narration-undo.test.ts) · [Восстановление файлов](../../apps/server/test/narration-jobs/publication.test.ts) |
| 5 | Пауза внутри готовой записи с метками и без них | Прошёл. С готовыми метками используется точная граница слова. Без меток требуется согласие на распознавание. При отказе запись сохраняется. На границе фрагментов запрос распознавания не нужен. Счётчик синтеза при добавлении паузы не увеличивается. [Паузы](../../apps/server/test/narration-assembly-wave.test.ts) · [Согласие](../../apps/server/test/narration-jobs/timing.test.ts) · [Studio](../../tests/browser/narration/assembly.ts) |
| 6 | Выборочное обновление произношения | Прошёл. Запрос отправляется для изменившегося фрагмента, соседние дубли сохраняются. Возврат прежнего правила повторно использует готовый дубль. Меняется произносимый текст, исходное написание остаётся в документе. [Словарь варианта](../../apps/server/test/narration-jobs/takes.test.ts) · [Kubernetes в чате](../../apps/server/test/agent-narration.test.ts) |
| 7 | Повтор синхронизации после рестарта с одним синтезом | Прошёл. Первый процесс синтезировал WAV и получил HTTP 503 при распознавании. Второй отправил только распознавание, по SHA-256 это тот же WAV. До публикации прежний монтаж сохраняется, суммарно один синтез. После потери рабочей копии агента синхронизация доступна в Studio. Отмена после публикации восстанавливает прежнюю композицию, метки и файлы правки. Поздняя ручная правка вызывает конфликт отмены. [Повтор распознавания](../../apps/server/test/narration-gemini.test.ts) · [Синхронизация и отмена](../../apps/server/test/narration-jobs/publication.test.ts) |

Для прослушивания собрана дорожка из девяти чередующихся WAV локального Windows SAPI с двумя короткими английскими фразами. Прослушаны все 55,0645 с и восемь стыков. Паузы слышны на каждом втором повторе, заметных щелчков, обрывов слов и скачков громкости не обнаружено. Эта проверка оценивает локальную сборку речи. Точность паузы дополнительно проверяется подсчётом отсчётов в тесте.

## Воспроизведение

В чистом checkout подготовьте зависимости, Chrome и каталог с FFmpeg и FFprobe. Выполните в PowerShell из корня репозитория. Браузерный сценарий сам запускает собранную Studio и использует временный профиль.

```powershell
bun install --frozen-lockfile
Remove-Item Env:GEMINI_API_KEY, Env:ROUTERAI_API_KEY, Env:POLZA_API_KEY -ErrorAction SilentlyContinue
Remove-Item Env:BESTGEN_TEST_STUDIO_URL, Env:BESTGEN_LOG_FILE -ErrorAction SilentlyContinue
$env:BESTGEN_STATE_DIR = Join-Path ([IO.Path]::GetTempPath()) ('bestgen-narration-' + [guid]::NewGuid())
$env:BESTGEN_FFMPEG_DIR = 'C:\path\to\ffmpeg\bin'
$env:HYPERFRAMES_BROWSER_PATH = 'C:\path\to\chrome.exe'
$env:BESTGEN_TEST_BROWSER = $env:HYPERFRAMES_BROWSER_PATH
bun --no-env-file run build
bun --no-env-file run test:browser
bun --no-env-file test apps/server/test
bun --no-env-file test tests/child-env.test.ts tests/child-process-env.test.ts tests/gateway-env.test.ts tests/start-env.test.ts apps/server/test/codex-catalog.test.ts
$env:BESTGEN_LOG_LEVEL = 'info'
bun --no-env-file test apps/server/test/narration-gemini.test.ts -t 'fresh server process'
$env:HYPERFRAMES_BROWSER_PATH = 'C:\path\to\chrome-headless-shell.exe'
$env:PRODUCER_WINDOWS_BEGINFRAME = 'true'
$env:PRODUCER_MAX_WORKERS = '4'
$env:BESTGEN_TEST_HOUR_MP4 = '1'
bun --no-env-file test apps/server/test/narration-job-export.test.ts -t 'interrupted hour'
```

Часовой тест использует минутные тоновые заготовки, статичную композицию 160 × 90 при одном кадре в секунду и тот же маршрут экспорта, что и редактор. `BESTGEN_TEST_HOUR_MP4=1` включает долгий рендер. Выполняйте тесты экспорта последовательно. Для них нужен доступ к локальному кешу HyperFrames. Для часового прогона на Windows подойдёт Chrome Headless Shell из установленного Desktop-комплекта.

Для отдельного замера RSS после настройки окружения выполните этот пример в PowerShell. Каждый запуск получает минутный WAV одинакового формата и повторяет его 15 или 60 раз.

```powershell
$measureDir = Join-Path $env:BESTGEN_STATE_DIR "memory"
New-Item -ItemType Directory -Force $measureDir | Out-Null
$minute = Join-Path $measureDir "minute.wav"
& (Join-Path $env:BESTGEN_FFMPEG_DIR "ffmpeg.exe") -nostdin -v error -y -f lavfi -i "sine=frequency=440:sample_rate=24000:duration=60" -ac 1 -c:a pcm_s16le $minute
$measure = @'
import { assembleFragmentAudio } from "./apps/server/src/features/narration/audio/assembly.ts";
const [path, folder, count] = Bun.argv.slice(1);
const source = { path, duration: 60, size: Bun.file(path).size, extension: "wav" };
const started = performance.now();
let peak = process.memoryUsage.rss();
const sample = () => { peak = Math.max(peak, process.memoryUsage.rss()); };
const timer = setInterval(sample, 50);
try {
  const { duration, path: wav } = await assembleFragmentAudio({
    jobDirectory: folder,
    sources: Array.from({ length: Number(count) }, () => source),
  });
  sample();
  console.log({ duration, peakRssBytes: peak, elapsedSeconds: (performance.now() - started) / 1000, wav });
} finally {
  clearInterval(timer);
}
'@
foreach ($minutes in 15, 60) {
  $outputDir = Join-Path $measureDir ("track-" + $minutes)
  New-Item -ItemType Directory -Force $outputDir | Out-Null
  bun --no-env-file -e $measure $minute $outputDir $minutes
}
```

Для проверки на слух повторите такую сборку на чередующихся речевых заготовках одинакового формата и прослушайте стыки, начало и конец. Точные паузы проверяет [аудиотест](../../apps/server/test/narration-assembly-wave.test.ts).
