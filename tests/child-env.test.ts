import { expect, test } from "bun:test";
import { childEnvironment } from "../scripts/child-env";

test("child processes keep ordinary settings but never inherit narration keys", () => {
  const source = {
    GEMINI_API_KEY: "test-gemini",
    ROUTERAI_API_KEY: "test-router",
    POLZA_API_KEY: "test-polza",
    gemini_api_key: "test-lower",
    PATH: "test-path",
  };
  expect(childEnvironment(source)).toEqual({ PATH: "test-path" });
  expect(source.GEMINI_API_KEY).toBe("test-gemini");
});

test("a real child receives ordinary settings without the inherited narration keys", async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      "-e",
      "process.stdout.write(JSON.stringify({g: process.env.GEMINI_API_KEY, r: process.env.ROUTERAI_API_KEY, p: process.env.POLZA_API_KEY, sentinel: process.env.SENTINEL}))",
    ],
    {
      env: childEnvironment({
        ...process.env,
        GEMINI_API_KEY: "test-g",
        ROUTERAI_API_KEY: "test-r",
        POLZA_API_KEY: "test-p",
        SENTINEL: "ok",
      }),
      stdout: "pipe",
    },
  );
  const result = await new Response(child.stdout).json();
  expect(await child.exited).toBe(0);
  expect(result).toEqual({ sentinel: "ok" });
});
