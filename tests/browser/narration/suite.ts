import type { Browser } from "puppeteer-core";
import { narrationPage } from "./fixture";
import { agentScript } from "../fixtures/agent-script";
import { checkFragments } from "./fragments";
import { checkAssembly } from "./assembly";
import {
  checkNarrationKey,
  checkVoiceSamples,
  checkVariantVoice,
  checkGeminiConnection,
  checkStorage,
} from "./settings";
import {
  checkSynchronization,
  checkJobRecovery,
  checkBackgroundJob,
  checkChatClip,
} from "./recovery";
import type { RunBrowserScenario } from "../selection";

export async function checkNarration(browser: Browser, run: RunBrowserScenario) {
  const scenarios = [
    checkFragments,
    checkNarrationKey,
    checkAssembly,
    checkVoiceSamples,
    checkVariantVoice,
    checkGeminiConnection,
    checkStorage,
    checkSynchronization,
    checkJobRecovery,
    checkBackgroundJob,
    checkChatClip,
  ];
  const content = await agentScript("narration-agent.tsx");
  for (const scenario of scenarios) {
    await run(scenario.name, async () => {
      const page = await browser.newPage();
      page.setDefaultTimeout(12000);
      try {
        await scenario(narrationPage(page, content));
      } finally {
        await page.close();
      }
    });
  }
}
