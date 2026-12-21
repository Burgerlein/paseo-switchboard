# Rules for coding agents

paseo-switchboard is a public Paseo plugin: an account switcher for Paseo agents
(several accounts per provider: Claude, Codex, Antigravity). Work is tracked in
GitHub issues of this repository.

## Workflow

- Read the issue completely, including comments, before you start:
  `gh issue view <nr> --comments`.
- If you were started on a branch `feature/<nr>-...` in your own worktree, commit
  there, push the branch and open a pull request that contains `Closes #<nr>`.
  Otherwise commit on `main` and `git push` to origin.
- Work in small steps; commit and push often.
- Run type check and tests before every push. Everything must be green.
- If a decision is genuinely unclear, stop and ask one short question with
  options and your recommendation. Decide small things yourself and note them
  in the README or CHANGELOG.

## Never touch real accounts

- Never develop or test against the real Paseo home (`~/.paseo`) or a running
  production daemon. Use a separate Paseo home (for example
  `--home /tmp/switchboard-paseo`, own daemon on another port) or pure unit tests
  with fakes.
- Never read or modify real provider config directories (`~/.claude`, `~/.codex`,
  `~/.claude-config`, Antigravity data) or any credentials.
- Test only with made-up accounts ("work", "personal", `user@example.com`).

## Public repository rules

- Before every push run `gh auth status`. The active account must be the
  repository owner's personal account (`Burgerlein`). If not:
  `gh auth switch --user Burgerlein`.
- No personal data anywhere (code, tests, commits, README, issues): no real
  e-mail addresses, account IDs, local paths containing user names, tokens, or
  company names. Examples only with made-up accounts.
- No `Co-Authored-By` lines and no attribution such as "Generated with ..." in
  commits, pull requests or files.
- Do not change the git author configured in this repository.
- Never `--force` or `--force-with-lease`. Never publish to npm.
- Commit messages: short, English, imperative.

## Design notes

- The core (accounts, default account, selection rules, auto-switch, exclusions
  like "do not use automatically" and "lock as default") is pure logic with tests
  without mocks: data in, data out.
- State lives in a file under the plugin's Paseo home, is written atomically and
  has backups.
- Account identities are sensitive. Default privacy mode is "hide": only the
  user-chosen label is shown. Addresses are used only to detect duplicate
  accounts and are never logged.
- ZeroSub (https://github.com/kapybara-org/zerosub, MIT) may be read as
  inspiration. Write your own code; do not copy larger parts.
