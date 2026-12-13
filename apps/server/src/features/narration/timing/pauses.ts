import type { NarrationFragment } from "../fragments/plan";
import type { FragmentAudio, FragmentTakeAudio } from "../persistence/takes";
import { narrationRecordingLimit } from "../persistence/pending";
import { spokenNarrationText } from "../fragments/script";
import { readSpeechWords } from "./word-cache";
import { TakeRecognitionUnavailable, unknownRecognitionProvider } from "./take-recognition";
import type { TimedWord } from "../providers/adapters/contract";
import { speechTokens } from "./cues";
export type RecognizeTake = (take: FragmentTakeAudio) => Promise<TimedWord[]>;
type AudioPause = { at: number; duration: number };
type Source = { fragment: NarrationFragment; source: FragmentTakeAudio };

export class NarrationPauseIssue extends Error {
  constructor(
    message: string,
    readonly canRecognize: boolean,
  ) {
    super(message);
  }
}

const unmatched =
  "Не удалось однозначно определить границу слов для точной паузы. Запись сохранена.";

async function takeWords(source: FragmentTakeAudio, recognize?: RecognizeTake) {
  const stored = await readSpeechWords(source.path);
  if (stored) return stored;
  if (!recognize)
    throw new NarrationPauseIssue(
      "Для паузы внутри дубля нужны метки слов. Распознавание записи может расходовать квоту.",
      true,
    );
  if (source.size > narrationRecordingLimit)
    throw new NarrationPauseIssue(
      "Этот дубль слишком велик для получения меток слов. Запись сохранена.",
      false,
    );
  try {
    return await recognize(source);
  } catch (error) {
    if (error instanceof TakeRecognitionUnavailable)
      throw new NarrationPauseIssue(error.message, false);
    throw new NarrationPauseIssue(
      "Не удалось получить метки слов. Дубль сохранён, распознавание можно повторить.",
      true,
    );
  }
}

function spokenBoundary(expected: string[], words: TimedWord[], after: number, duration: number) {
  const tokens = words.flatMap((word) => speechTokens(word.word).map((token) => ({ token, word })));
  if (
    tokens.length !== expected.length ||
    tokens.some(({ token }, index) => token !== expected[index])
  )
    throw new NarrationPauseIssue(unmatched, false);
  const previous = tokens[after - 1]?.word;
  const next = tokens[after]?.word;
  if (
    !previous ||
    !next ||
    previous === next ||
    previous.start < 0 ||
    previous.end <= previous.start ||
    next.start < previous.end ||
    next.end <= next.start ||
    next.end > duration + 0.001
  )
    throw new NarrationPauseIssue(unmatched, false);
  return previous.end;
}

export async function locateNarrationPauses(sources: Source[], recognize?: RecognizeTake) {
  if (recognize) {
    for (const { fragment, source } of sources)
      if (
        !source.provider &&
        fragment.pauses?.some(({ at }) => !at) &&
        !(await readSpeechWords(source.path))
      )
        throw new NarrationPauseIssue(unknownRecognitionProvider, false);
  }
  const output: (FragmentAudio & { pauses?: AudioPause[] })[] = [];
  for (const { fragment, source } of sources) {
    if (!fragment.pauses?.length) {
      output.push(source);
      continue;
    }
    const expected = speechTokens(
      fragment.spokenText ?? spokenNarrationText(fragment.synthesisText),
    );
    const pauses: AudioPause[] = [];
    let words: TimedWord[] | undefined;
    for (const pause of fragment.pauses) {
      const { at, duration, afterWords } = pause;
      if (at) {
        pauses.push({ at: at === "start" ? 0 : source.duration, duration });
      } else {
        if (afterWords < 1) throw new NarrationPauseIssue(unmatched, false);
        words ??= await takeWords(source, recognize);
        pauses.push({ at: spokenBoundary(expected, words, afterWords, source.duration), duration });
      }
    }
    output.push({ ...source, pauses });
  }
  return output;
}
