import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";

const root = resolve(import.meta.dir, "..");
const sources = new Bun.Glob("{apps,packages}/*/src/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}");
const transpiler = new Bun.Transpiler({ loader: "tsx" });

function workspace(file: string) {
  const [group, name] = relative(root, file).split(sep);
  return (group === "apps" || group === "packages") && name ? `${group}/${name}` : undefined;
}

function checkWorkspaceImports() {
  const files = Array.from(sources.scanSync({ cwd: root }), (file) => resolve(root, file)).sort();
  const sourceFiles = new Set(files);
  const dependencies = new Map<string, string[]>();
  const violations: string[] = [];

  for (const file of files) {
    const owner = workspace(file);
    const edges: string[] = [];
    dependencies.set(file, edges);
    for (const { path } of transpiler.scanImports(readFileSync(file, "utf8"))) {
      let base = dirname(file);
      let specifier = path;
      if (owner === "apps/studio" && path.startsWith("@/")) {
        base = resolve(root, "apps/studio/src");
        specifier = `./${path.slice(2)}`;
      }
      if (!specifier.startsWith("./") && !specifier.startsWith("../")) continue;

      const targetOwner = workspace(resolve(base, specifier));
      if (targetOwner && targetOwner !== owner) {
        violations.push(`${relative(root, file)} imports ${path} across workspace directories`);
        continue;
      }

      try {
        const target = Bun.resolveSync(specifier, base);
        if (sourceFiles.has(target)) edges.push(target);
      } catch {
        // Type checking and the workspace builds verify that imports resolve.
      }
    }
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(file: string) {
    if (visiting.has(file)) {
      const stack = [...visiting];
      const cycle = [...stack.slice(stack.indexOf(file)), file];
      violations.push(cycle.map((entry) => relative(root, entry)).join(" -> "));
      return;
    }
    if (visited.has(file)) return;
    visiting.add(file);
    for (const dependency of dependencies.get(file) ?? []) visit(dependency);
    visiting.delete(file);
    visited.add(file);
  }
  for (const file of files) visit(file);

  expect(files.length).toBeGreaterThan(0);
  expect(violations).toEqual([]);
}

test(
  "workspace imports respect package interfaces and local runtime dependencies are acyclic",
  checkWorkspaceImports,
  { timeout: 20_000 },
);
