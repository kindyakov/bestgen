"use client";

import { StudioErrorScreen } from "@/shared/ui/studio-error-screen";

export default function PageError({ retry }: { retry: () => void }) {
  return (
    <StudioErrorScreen
      title="Не удалось открыть страницу"
      description="Попробуйте загрузить страницу ещё раз."
      retry={retry}
    />
  );
}
