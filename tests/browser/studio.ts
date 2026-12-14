import type { Browser } from "puppeteer-core";
import type { browserSelection } from "./selection";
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
import { checkChatAnimation } from "./chat/animation";
import { checkChatReview } from "./chat/review";
import { checkChatStoryboard } from "./chat/storyboard";
import { checkStyleComparison } from "./chat/style-comparison";
import { checkChatInteractive, checkChatInteractiveFollowUp } from "./chat/interactive";
import { checkChatVoice } from "./chat/interactive-voice";
import { checkChatInteractiveHistory } from "./chat/interactive-history";
import { checkChatHistory } from "./chat/history";
import { checkChatCodexInteractions } from "./chat/codex-interactions";

type Selection = ReturnType<typeof browserSelection>;
type Suite = { browser: Browser; studio: ReturnType<typeof studioFixture>; selection: Selection };

const groups = {
  "desktop/confirmation": ({ browser, selection }: Suite) =>
    checkUpdateConfirmation(browser, selection.run),
  "narration/agent": ({ browser, selection }: Suite) => checkNarration(browser, selection.run),
  "desktop/updates": ({ studio }: Suite) => checkDesktopUpdates(studio),
  "projects/templates": ({ studio }: Suite) => checkTemplates(studio),
  "editor/preview": ({ studio }: Suite) => checkPreview(studio),
  "editor/canvas": ({ studio }: Suite) => checkCanvas(studio),
  "editor/workspace": ({ studio }: Suite) => checkWorkspace(studio),
  "projects/variants": ({ studio }: Suite) => checkVariants(studio),
  "narration/catalog": ({ studio }: Suite) => checkStudioCatalog(studio),
  "editor/timeline": ({ studio }: Suite) => checkTimeline(studio),
  "projects/documents": ({ studio }: Suite) => checkDocuments(studio),
  "projects/assets": ({ studio }: Suite) => checkAssets(studio),
  "chat/conversation": ({ studio }: Suite) => checkConversation(studio),
  "chat/workspace": ({ studio }: Suite) => checkChatWorkspace(studio),
  "chat/width-agent": ({ browser, selection }: Suite) =>
    selection.run("ui-sdk agent discovers and selects chat widths", () =>
      checkChatWidthAgent(browser),
    ),
  "chat/reconnect": ({ studio }: Suite) => checkChatReconnect(studio),
  "chat/commands": ({ studio }: Suite) => checkChatCommands(studio),
  "chat/composer": ({ studio }: Suite) => checkChatComposer(studio),
  "chat/interactive": ({ studio }: Suite) => checkChatInteractive(studio),
  "chat/interactive-voice": ({ studio }: Suite) => checkChatVoice(studio),
  "chat/animation": ({ studio }: Suite) => checkChatAnimation(studio),
  "chat/review": ({ studio }: Suite) => checkChatReview(studio),
  "chat/storyboard": ({ studio }: Suite) => checkChatStoryboard(studio),
  "chat/style-comparison": ({ studio }: Suite) => checkStyleComparison(studio),
  "chat/interactive-follow-up": ({ studio }: Suite) => checkChatInteractiveFollowUp(studio),
  "chat/interactive-history": ({ studio }: Suite) => checkChatInteractiveHistory(studio),
  "chat/history": ({ studio }: Suite) => checkChatHistory(studio),
  "chat/codex-interactions": ({ studio }: Suite) => checkChatCodexInteractions(studio),
};

export const browserGroups = Object.keys(groups);

export async function checkStudio(
  browser: Browser,
  origin: string,
  folder: string,
  selection: Selection,
) {
  const studio = studioFixture(browser, origin, folder, selection.run);
  for (const [name, run] of Object.entries(groups)) {
    if (selection.includesGroup(name)) await run({ browser, studio, selection });
  }
  selection.assertRan();
}
