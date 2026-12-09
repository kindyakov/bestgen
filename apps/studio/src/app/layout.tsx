import type { Metadata } from "next";
import type { ReactNode } from "react";
import { applyThemeBeforePaint } from "@/shared/theme/theme-preference";
import { OverlayProvider } from "@/shared/ui/overlay-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Bestgen",
  description: "Локальная студия для создания видео",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: applyThemeBeforePaint }} />
      </head>
      <body>
        <OverlayProvider>{children}</OverlayProvider>
      </body>
    </html>
  );
}
