import type { TimedWord } from "../providers/adapters/contract";
import { speechTokens } from "./cues";
type ScriptPart = { text: string; fragmentId?: string };
type Discrepancy = {
  kind: "missing" | "repeated" | "number";
  start: number;
  expected?: string;
  actual?: string;
  fragmentId?: string;
};
const lookAhead = 12;

export function narrationDiscrepancies(parts: ScriptPart[], words: TimedWord[]) {
  const expected = parts.flatMap(({ text, fragmentId }) =>
    speechTokens(text).map((token) => ({ token, fragmentId })),
  );
  const actual = words.flatMap(({ word, start, end }) =>
    speechTokens(word).map((token) => ({ token, start, end })),
  );
  const discrepancies: Discrepancy[] = [];
  let script = 0;
  let audio = 0;
  while (script < expected.length || audio < actual.length) {
    const written = expected[script];
    const spoken = actual[audio];
    if (written?.token === spoken?.token) {
      script++;
      audio++;
      continue;
    }
    const fragmentId = written?.fragmentId ?? expected[script - 1]?.fragmentId;
    if (written && spoken && /^\d+$/.test(written.token) && /^\d+$/.test(spoken.token)) {
      discrepancies.push({
        kind: "number",
        start: spoken.start,
        expected: written.token,
        actual: spoken.token,
        fragmentId,
      });
      script++;
      audio++;
      continue;
    }
    // Keep alignment local so long lectures and long gaps have bounded comparison cost.
    const upcomingSpeech = actual.slice(audio + 1, audio + lookAhead + 1);
    const upcomingScript = expected.slice(script + 1, script + lookAhead + 1);
    const heardLater = upcomingSpeech.findIndex(({ token }) => token === written?.token);
    const writtenLater = upcomingScript.findIndex(({ token }) => token === spoken?.token);
    const repeated =
      spoken &&
      expected
        .slice(Math.max(0, script - lookAhead), script)
        .some(({ token }) => token === spoken.token);
    if (
      spoken &&
      (repeated || !written || (heardLater >= 0 && (writtenLater < 0 || heardLater < writtenLater)))
    ) {
      if (repeated) {
        discrepancies.push({
          kind: "repeated",
          start: spoken.start,
          actual: spoken.token,
          fragmentId,
        });
      }
      audio++;
      continue;
    }
    if (written) {
      discrepancies.push({
        kind: "missing",
        start: spoken?.start ?? actual[audio - 1]?.end ?? 0,
        expected: written.token,
        fragmentId,
      });
      script++;
      if (spoken && writtenLater < 0 && heardLater < 0) audio++;
    }
  }
  return discrepancies;
}
