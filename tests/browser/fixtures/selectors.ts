import type { Page } from "puppeteer-core";

export const loader = '[data-studio-loading="true"]';

export async function waitForStudioReady(page: Page, timeout?: number) {
  // The initial HTML can omit the loader before hydration mounts it.
  await page.waitForFunction(
    () => {
      const overlay = document.querySelector('[data-studio-loading="false"]');
      return overlay && getComputedStyle(overlay).pointerEvents === "none";
    },
    { timeout },
  );
}
export const preview = 'section[aria-label="Предпросмотр композиции"]';
export const play = `${preview} button[aria-label="Воспроизвести"]`;
export const sidebar = '[aria-label="Проекты и материалы"]';
export const sidePanel = '[data-studio-overlay="sidebar"][data-open]';
export const backdrop = ".studio-overlay-backdrop";
export const transcript = '[data-slot="conversation-content"]';
export const fullscreenTable = '[data-streamdown="table-fullscreen"]';
export const manualProjectFolder = 'button[aria-controls="manual-project-path"]';
