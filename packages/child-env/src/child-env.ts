import keys from "./narration-env.json";

const narrationKeys = new Set(keys);

export function narrationEnvironment(source: Record<string, unknown>): NodeJS.ProcessEnv {
  const credentials: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(source)) {
    const name = key.toUpperCase();
    if (narrationKeys.has(name) && typeof value === "string") credentials[name] = value;
  }
  return credentials;
}

export function childEnvironment(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(base).filter(([key]) => !narrationKeys.has(key.toUpperCase())),
  );
}
