import type { Browser } from "puppeteer-core";
import { studioFixture } from "./fixtures/studio";
import { checkUpdateConfirmation, checkDesktopUpdates } from "./desktop/updates";
import { checkNarration } from "./narration/suite";
import { checkStudioCatalog } from "./narration/studio-catalog";
import { checkTemplates } from "./projects/templates";
import { checkPreview } from "./editor/preview";
import { checkCanvas } from "./editor/canvas";
import { checkWorkspace } from "./editor/workspace";
import { checkVariants } from "./projects/variants";
import { checkTimeline } from "./editor/timeline";
import { checkDocuments } from "./projects/documents";
import { checkAssets } from "./projects/assets";
import { checkConversation } from "./chat/conversation";
import { checkChatWorkspace } from "./chat/workspace";
import { checkChatWidthAgent } from "./chat/width-agent";
import { checkChatReconnect } from "./chat/reconnect";
import { checkChatComposer } from "./chat/composer";
import { checkChatCommands } from "./chat/commands";
import { checkChatHistory } from "./chat/history";
import { checkChatCodexInteractions } from "./chat/codex-interactions";

export async function checkStudio(browser: Browser, origin: string, folder: string) {
  await checkUpdateConfirmation(browser);
  await checkNarration(browser);

  const studio = studioFixture(browser, origin, folder);
  await checkDesktopUpdates(studio);
  await checkTemplates(studio);
  await checkPreview(studio);
  await checkCanvas(studio);
  await checkWorkspace(studio);
  await checkVariants(studio);
  await checkStudioCatalog(studio);
  await checkTimeline(studio);
  await checkDocuments(studio);
  await checkAssets(studio);
  await checkConversation(studio);
  await checkChatWorkspace(studio);
  await checkChatWidthAgent(browser);
  await checkChatReconnect(studio);
  await checkChatCommands(studio);
  await checkChatComposer(studio);
  await checkChatHistory(studio);
  await checkChatCodexInteractions(studio);
}
