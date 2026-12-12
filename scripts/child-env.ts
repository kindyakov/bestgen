import keys from "./narration-env.json";

const narrationKeys = new Set(keys);

export function childEnvironment(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(base).filter(([key]) => !narrationKeys.has(key.toUpperCase())),
  );
}
