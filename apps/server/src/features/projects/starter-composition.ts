export const starterComposition = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <title>Начальная композиция</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; background: #101333; color: #fff; font-family: system-ui; }
    main { width: 1280px; height: 720px; position: relative; overflow: hidden; background: radial-gradient(ellipse at 82% 25%, #5345cc, #151743 52%, #11132e); }
    .content { position: absolute; inset: 230px 90px auto; }
    .accent { width: 86px; height: 8px; border-radius: 6px; background: #40eddd; }
    h1 { margin: 26px 0 0; font-size: 80px; letter-spacing: -0.07em; }
    p { margin: 12px 0; font-size: 28px; color: #e2e4ff; }
  </style>
</head>
<body>
  <main data-composition-id="main" data-start="0" data-duration="8" data-width="1280" data-height="720" data-fps="30" data-no-timeline>
    <div class="content">
      <div class="accent"></div>
      <h1>Начальная композиция</h1>
      <p class="clip" data-start="0" data-duration="4" data-track-index="0">Проект готов к монтажу</p>
      <p class="clip" data-start="4" data-duration="4" data-track-index="0">Вторая половина композиции</p>
    </div>
  </main>
</body>
</html>
`;
