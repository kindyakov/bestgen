export const projectFormats = ["9:16", "16:9"] as const;
export type ProjectFormat = (typeof projectFormats)[number];
const starterClipDuration = 4;
export const starterDuration = starterClipDuration * 2;

export function starterComposition(format: ProjectFormat) {
  const portrait = format === "9:16";
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <title>Начальная композиция</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; background: #101333; color: #fff; font-family: system-ui; }
    main { width: ${width}px; height: ${height}px; position: relative; overflow: hidden; background: radial-gradient(ellipse at 82% 25%, #5345cc, #151743 52%, #11132e); }
    .content { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; padding-inline: 9%; }
    .accent { width: 86px; height: 8px; border-radius: 6px; background: #40eddd; }
    h1 { margin: 30px 0 0; font-size: ${portrait ? 96 : 120}px; line-height: 1.04; text-wrap: balance; letter-spacing: -0.055em; }
    p { margin: 20px 0; font-size: ${portrait ? 36 : 42}px; color: #e2e4ff; }
  </style>
</head>
<body>
  <main data-composition-id="main" data-start="0" data-duration="${starterDuration}" data-width="${width}" data-height="${height}" data-fps="30" data-no-timeline>
    <div class="content">
      <div class="accent"></div>
      <h1>Начальная композиция</h1>
      <p class="clip" data-bestgen-group="starter-1" data-bestgen-scene-start="0" data-bestgen-scene-duration="${starterClipDuration}" data-start="0" data-duration="${starterClipDuration}" data-track-index="0">Проект готов к монтажу</p>
      <p class="clip" data-bestgen-group="starter-2" data-bestgen-scene-start="${starterClipDuration}" data-bestgen-scene-duration="${starterClipDuration}" data-start="${starterClipDuration}" data-duration="${starterClipDuration}" data-track-index="0">Вторая половина композиции</p>
    </div>
  </main>
</body>
</html>
`;
}
