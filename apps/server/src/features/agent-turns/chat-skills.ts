import { lstat, readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

type ChatSkill = { name: string; description?: string };

async function skillsIn(root: string) {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const skills = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map(async (entry) => {
        try {
          const path = join(root, entry.name, "SKILL.md");
          const info = await lstat(path);
          if (!info.isFile() || info.size > 256 * 1024) return;
          const source = await readFile(path, "utf8");
          const frontmatter = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
          if (!frontmatter?.[1]) return;
          const metadata = Bun.YAML.parse(frontmatter[1]) as Partial<ChatSkill> | undefined;
          if (typeof metadata?.name !== "string" || !/^[\w.-]{1,100}$/.test(metadata.name)) return;
          return {
            name: metadata.name,
            description:
              typeof metadata.description === "string"
                ? metadata.description.replace(/\s+/g, " ").trim().slice(0, 240)
                : undefined,
          };
        } catch {
          return;
        }
      }),
  );
  return skills.filter((skill): skill is NonNullable<typeof skill> => skill !== undefined);
}

export async function chatSkills(folder: string, engine: "codex" | "claude") {
  const codex = process.env.CODEX_HOME ?? join(homedir(), ".codex");
  const roots =
    engine === "codex"
      ? [
          join(folder, ".agents", "skills"),
          join(homedir(), ".agents", "skills"),
          join(codex, "skills"),
          join(codex, "skills", ".system"),
        ]
      : [
          join(folder, ".claude", "skills"),
          join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "skills"),
        ];
  const available = new Map<string, ChatSkill>();
  for (const skill of (await Promise.all(roots.map(skillsIn))).flat()) {
    if (!available.has(skill.name)) available.set(skill.name, skill);
  }
  return [...available.values()].sort((left, right) => left.name.localeCompare(right.name));
}
