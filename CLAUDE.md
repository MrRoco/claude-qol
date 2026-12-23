# claude-qol

A marketplace (`qol`) of quality-of-life mods for Claude Code. Scope, decisions and phase
contracts live in `.plan/` (local only, not committed). Read `.plan/scope.md` before changing
anything when it exists.

## Clean room (non-negotiable)

These mods are independent rebuilds of features seen elsewhere. Never open third-party mod
source, in particular anything under `plugins/` in `~/.claude/local-marketplaces/benai-mods/`
or `~/.claude/plugins/cache/benai-mods/`. Build only from the phase contract, the official docs
(<https://code.claude.com/docs/en/plugins/mods/overview.md>) and the generated type files in a
mod's `.claude-plugin/types/`. The full rule is non-negotiable 1 in `.plan/scope.md`.

## Commands

```bash
claude --plugin-dir ./plugins/<name>   # develop one mod with hot reload
scripts/check.sh                       # validate the marketplace and every mod, run all tests
```

## Rules

- Least privilege: a mod only calls the mods API methods it needs. Every `$.process.*`,
  `$.fs.write`, `$.http.fetch` or `$.mcp.call` must be justified in the phase contract.
- No secrets or personal data written to disk or logs unless the contract says so.
- Plugin names never start with `claude-`.
- Own names, texts and look. Never reuse another mod's names or UI texts.
- Generated files (`.claude-plugin/types/`, a generated `tsconfig.json`) are not committed.
- Commits: conventional commit format, imperative mood, no AI attribution trailers.
- Tested on Claude Code 2.1.328.
- Spike host capabilities before writing a contract (for example which tools are offered),
  with a short live probe: the test kit raises events a real session may never deliver.
- Always give `tool.call` hooks a tool matcher. A matcher-less one turns off background
  moves, live output and Code Mode's wait for every tool.
- Keep hook counter state synchronous: never check state across an `await`, so parallel
  calls can't race.
- A shell command counts as read-only only for a known set of its options. Write such lists
  as option allowlists, never as a list of known write options.

## Rules from corrections

- When adding or changing plugins, update the test-case markdown with tests for each new plugin. (added 24-11-2026)
- Leave the workspace as clean as possible: remove temporary worktrees and branches you created once their work is merged. (added 24-11-2026)
