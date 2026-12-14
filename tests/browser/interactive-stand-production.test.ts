import { expect, test } from "bun:test";
import { join } from "node:path";

test.skipIf(!process.env.BESTGEN_TEST_PRODUCTION_URL)(
  "production has no interactive stand route or client code",
  async () => {
    const response = await fetch(process.env.BESTGEN_TEST_PRODUCTION_URL + "/dev/interactive");
    expect(response.status).toBe(404);
    const root = join(import.meta.dir, "../../apps/studio/.next/static");
    const glob = new Bun.Glob("**/*.js");
    let count = 0;
    for await (const path of glob.scan({ cwd: root })) {
      count++;
      const source = await Bun.file(join(root, path)).text();
      expect(source).not.toContain("data-stand-theme");
      expect(source).not.toContain("interactive-dev/stand");
    }
    expect(count).toBeGreaterThan(0);
  },
);
