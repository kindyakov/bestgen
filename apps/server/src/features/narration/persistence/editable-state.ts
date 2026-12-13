import {
  parseVariantNarrationSettings,
  variantNarrationSettingsPath,
} from "../providers/settings/variant";
import { narrationSelectionsPath, parseNarrationSelections } from "../takes/catalogue";
import {
  parsePronunciationDictionary,
  pronunciationDictionaryPath,
  validatePronunciationDictionary,
} from "./pronunciation";

const validators = new Map<string, (contents: string) => unknown>([
  [variantNarrationSettingsPath, parseVariantNarrationSettings],
  [
    pronunciationDictionaryPath,
    (value) => validatePronunciationDictionary(parsePronunciationDictionary(value)),
  ],
  [narrationSelectionsPath, parseNarrationSelections],
]);

export const narrationTurnPaths = [...validators.keys()];

export function validateNarrationTurnFile(path: string, value: string) {
  validators.get(path)?.(value);
}
