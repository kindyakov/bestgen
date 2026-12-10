"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";

import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/react/drawer";
import { Settings, X } from "lucide-react";
import { DesktopUpdateSettings } from "@/features/desktop-updates/desktop-updates";
import { NarrationSettings } from "@/features/narration/narration-settings";
import { ActionButton } from "@/shared/ui/action-button";

export function SettingsDrawer() {
  return (
    <Drawer side="end">
      <Tooltip delay={250}>
        <TooltipTrigger
          render={
            <DrawerTrigger
              aria-label="Настройки"

              render={<ActionButton intent="quiet" className="size-9 shrink-0 px-0" />}
            >
              <Settings aria-hidden="true" className="size-[1.05rem]" />
            </DrawerTrigger>
          }
        />
        <TooltipContent
          side="top"
          sideOffset={8}
          className="z-50 rounded-md border border-edge bg-raised px-2.5 py-1.5 text-xs text-ink"
        >
          {"Настройки"}
        </TooltipContent>
      </Tooltip>
      <DrawerBackdrop className="bg-transparent" />
      <DrawerContent
        data-studio-overlay
        initialFocus="content"
        className="flex w-[min(100vw,28rem)] max-w-none flex-col rounded-none border-0 border-l border-edge bg-panel p-0 text-ink shadow-2xl"
      >
        <header className="flex min-h-16 shrink-0 items-center gap-3 border-b border-edge px-5">
          <Settings aria-hidden="true" className="size-5 text-subtle" />
          <DrawerTitle className="mr-auto text-lg font-semibold">Настройки</DrawerTitle>
          <DrawerClose
            aria-label="Закрыть настройки"
            render={<ActionButton intent="quiet" className="size-8 min-h-8 px-0" />}
          >
            <X aria-hidden="true" className="size-4" />
          </DrawerClose>
        </header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          <DesktopUpdateSettings />
          <NarrationSettings />
        </div>
      </DrawerContent>
    </Drawer>
  );
}
