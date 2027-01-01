# Contributing to Bestgen

Start with [open issues](https://github.com/kindyakov/bestgen/issues) and the [roadmap](ROADMAP.md). For a bug, tell us where the result diverged along this path: **script → scene → timeline → MP4**. For a feature, describe a specific task and how someone could verify it.

1. Branch from `develop`. Read the [project guide](docs/architecture.md) and the relevant AGENTS.md before changing code.
2. Follow the [setup instructions](README.md). Reproduce the problem with a minimal scene with a generated colour block and silent audio.
3. Keep the patch focused and add a regression check when behaviour changes. From the repository root run `bun run verify`. For Studio interactions also run `bun run test:browser`.
4. Open a pull request against `develop`. Link the issue, explain the observable change and list commands, results and any checks skipped. For documentation edits, verify paths and commands against the current tree.

Only contribute material you have the right to share under [MPL 2.0](LICENSE). Identify third-party sources and retain their notices. Keep credentials and user files out of patches. Follow the [security policy](SECURITY.md) for private reports.
