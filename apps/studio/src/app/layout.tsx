import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DesktopUpdates } from "@/features/desktop-updates/desktop-updates";
import { applyThemeBeforePaint } from "@/shared/theme/theme-preference";
import { OverlayProvider } from "@/shared/ui/overlay-provider";
import { ToastViewport } from "@/shared/ui/toast";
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
        <OverlayProvider>
          <DesktopUpdates>
            {children}
            <ToastViewport />
          </DesktopUpdates>
        </OverlayProvider>
      </body>
    </html>
  );
}
