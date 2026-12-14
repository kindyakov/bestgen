import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chatSkills } from "../src/features/agent-turns/session/chat-skills";

test("chat suggestions read project skill metadata for the selected agent", async () => {
  const project = await mkdtemp(join(tmpdir(), "bestgen-chat-skills-"));
  const codex = join(project, ".agents", "skills", "bestgen-test-camera");
  const claude = join(project, ".claude", "skills", "bestgen-test-light");
  const personal = join(project, ".agents", "skills", "bestgen-test-draft");
  try {
    await Promise.all([codex, claude, personal].map((path) => mkdir(path, { recursive: true })));
    await Promise.all([
      writeFile(
        join(codex, "SKILL.md"),
        "\uFEFF---\r\nname: bestgen-test-camera\r\ndescription: >\r\n  Плавное движение\r\n  камеры.\r\n---\r\nТело навыка.",
      ),
      writeFile(join(claude, "SKILL.md"), "---\nname: bestgen-test-light\n---\nСвет."),
      writeFile(join(personal, "SKILL.md"), "---\nname: [неверно]\n---\nЧерновик."),
    ]);
    const codexSkills = await chatSkills(project, "codex");
    const claudeSkills = await chatSkills(project, "claude");
    expect(codexSkills.filter(({ name }) => name.startsWith("bestgen-test-"))).toEqual([
      { name: "bestgen-test-camera", description: "Плавное движение камеры." },
    ]);
    expect(claudeSkills.filter(({ name }) => name.startsWith("bestgen-test-"))).toEqual([
      { name: "bestgen-test-light", description: undefined },
    ]);
  } finally {
    await rm(project, { force: true, recursive: true });
  }
});
