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
export async function checkNarration(browser: Browser) {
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
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    try {
      await scenario(narrationPage(page, content));
      process.stdout.write("PASS " + scenario.name + "\n");
    } finally {
      await page.close();
    }
  }
}
