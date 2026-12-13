import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { api } from "../../src/api";
import userFiles from "../../src/infrastructure/user-files.json";
import { wav, post, waitForJob, withNarrationFixture } from "./fixture";

test("plans and synthesizes within a model limit from the provider catalogue", async () => {
  const calls: string[] = [];
  const previousKey = process.env.POLZA_API_KEY;
  process.env.POLZA_API_KEY = "fixture-narration-limit";
  const transport = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const request = new Request(input, init);
        expect(request.headers.get("authorization")).toBe("Bearer fixture-narration-limit");
        if (request.url === "https://polza.ai/api/v1/models?type=tts")
          return Response.json({
            data: [{ id: "fixture/short", type: "tts", parameters: { max_input_chars: 50 } }],
          });
        expect(request.url).toBe("https://polza.ai/api/v1/audio/speech");
        const { input: text } = await request.json();
        calls.push(text);
        if (text.length > 50) return new Response(null, { status: 422 });
        return new Response(wav, { headers: { "content-type": "audio/wav" } });
      },
      { preconnect: fetch.preconnect },
    ),
  );
  try {
    await withNarrationFixture(async ({ folder, path }) => {
      const selection = { provider: "polza", model: "fixture/short", voice: "fixture-voice" };
      await Bun.write(
        join(process.env.BESTGEN_STATE_DIR!, userFiles.settings),
        JSON.stringify({
          provider: "polza",
          providers: { polza: selection },
        }),
      );
      await Bun.write(join(folder, "narration.md"), "А".repeat(44) + " " + "Б".repeat(45));
      expect((await post("/narration/settings/catalog", { provider: "polza" })).status).toBe(200);
      const plan = await (await post(path + "/plan", {})).json();
      expect(plan).toMatchObject({ characters: 90, totalFragments: 2, newFragments: 2 });
      expect(calls).toEqual([]);
      const { id } = await (await post(path, { fingerprint: plan.fingerprint })).json();
      await waitForJob(path, id, "completed");
      expect(calls.toSorted()).toEqual(["А".repeat(44), "Б".repeat(45)]);

      const updates = [
        {
          word: "МГУ",
          pronunciation: "Московский государственный университет имени Михаила Ломоносова",
        },
        { word: "Большой театр", pronunciation: "Величественный Большой театр" },
      ];
      const dictionary = path.replace(/jobs$/, "settings/pronunciation");
      expect(
        (
          await api.request(dictionary, {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ entries: updates }),
          })
        ).status,
      ).toBe(200);
      calls.length = 0;
      await Bun.write(join(folder, "narration.md"), "МГУ");
      const oversized = await post(path + "/plan", {});
      expect(oversized.status).toBe(422);
      expect(await oversized.json()).toMatchObject({
        message: expect.stringContaining("Сократите правило в словаре"),
      });
      expect(calls).toEqual([]);

      await Bun.write(join(folder, "narration.md"), `${"А".repeat(40)} Большой театр рядом`);
      const phrase = await post(path, {});
      expect(phrase.status).toBe(200);
      await waitForJob(path, (await phrase.json()).id, "completed");
      expect(calls.toSorted()).toEqual(["А".repeat(40), "Величественный Большой театр рядом"]);
    });
  } finally {
    transport.mockRestore();
    if (previousKey === undefined) delete process.env.POLZA_API_KEY;
    else process.env.POLZA_API_KEY = previousKey;
  }
});
