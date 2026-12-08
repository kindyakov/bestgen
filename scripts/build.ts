const entries = process.argv.slice(2);
const args = entries.length
  ? ["build", "--target", "browser", "--outdir", "dist", ...entries]
  : ["run", "--filter", "./apps/*", "build"];

const build = Bun.spawn([process.execPath, ...args], { stdout: "inherit", stderr: "inherit" });
process.exitCode = await build.exited;
export {};
