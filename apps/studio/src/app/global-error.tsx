"use client";

import { StudioErrorScreen } from "@/shared/ui/studio-error-screen";
import "./globals.css";

export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="ru">
      <head>
        <title>Ошибка студии · Bestgen</title>
      </head>
      <body>
        <StudioErrorScreen
          title="Не удалось запустить студию"
          description="Попробуйте открыть Bestgen ещё раз."
          retry={retry}
        />
      </body>
    </html>
  );
}
