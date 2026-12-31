# Changelog

## 0.2.0 (unreleased)

- Built against the Paseo plugin SDK 0.22.1; requires Paseo 0.22 or newer.
- Usage per Claude account in the settings: 5-hour and weekly bars, reset times, source and age. Read live one account at a time (default every 10 minutes), with back-off and Retry-After; falls back to Claude Code's cached value. Can be turned off.
- Switch inside a session: at a limit the agent moves to the next *free* account (accounts with a window at 100 % are skipped), its session is reopened on the new account and it is asked to continue. Claude conversations are carried over by copying the working directory's session files from the old account's folder (missing or newer files only; nothing is deleted). Setting *Continue on the new account at once* (on by default).
- Claude history: when a session opens, the working directory's sessions are brought over from all other Switchboard accounts (missing or newer files only), not just from the last one. If Claude still reports "No conversation found with session ID", the plugin finds that session in another account, copies it, reopens the session and continues.
- Picking another account in the composer menu or with `/account` switches on the server: assign, reopen the session, and continue if the last turn stopped at a limit. A working agent is not interrupted.
- Fix: a limit is counted against the account the session really runs on (not one assigned since), and only the window the notice names ("5-hour", "weekly") is marked full. More Claude windows are shown, e.g. *Weekly · Fable*.
- Limit notices are recognised by Paseo's `rate_limit` code and by text such as "You've hit your 5-hour limit"; the account that hit it counts as full until its reset, even if the last reading was lower.
- Claude plan per account (Max 20x, Max 5x, Pro, Team, …) as a badge, read from the same stored login as the usage; no extra request.
- Sign-in state per account from the provider CLI (`claude auth status`, `codex login status`, `agy models`) as a badge, checked when the settings open and after *Done*.
- Antigravity usage per account through `agy usage --json` in the account's environment (same interval and back-off as Claude); unknown answers are logged by shape only.
- Codex usage and plan per account through `codex app-server` (`account/read`, `account/rateLimits/read`) in the account's environment; no token is read by the plugin.
- *Sign in* button per account runs the CLI with the account's login folder and mirrors it inside the settings (screen, login link, menu keys, code field), so the settings stay open.
- Settings show accounts as tiles per provider (two columns where there is room): actions as icons, badges for default, manual-only and limits, usage bars, agent count and freshness; *Add account* next to each provider.
- Sidebar entry *Accounts* at the top (desktop and mobile): opens the accounts screen and shows the default Claude account's usage (`5h 11 · 7d 60`, or `Limit`).
- The composer pill also shows the agent's model and effort (`Opus 5.5 · high · 5h 8 · 7d 60`); the menu names account, model and effort at the top.
- Composer menu for running agents: the pill shows usage (`5h 9 · 7d 43`); the menu lists accounts with a check, usage and reset times, plus *Follow default* and *Manage accounts…* (opens the accounts screen). New agents get the same usage line in their account list.
- Account in the composer: a choice for new agents (stored as agent metadata), and a pill with account and usage on running agents that switches the account for the next session.
- The agent label `switchboard.account` now also applies at creation (Paseo 0.22 passes labels to the hook).
- Fix: the automatic switch now starts from the account an agent was given via `SWITCHBOARD_ACCOUNT` (or its agent label), not from the default.
- Account value `auto` (label, composer metadata or `SWITCHBOARD_ACCOUNT`): the freest allowed account at the first session, then kept. Label `switchboard.allowed` works like `SWITCHBOARD_ALLOWED`, so agents spawned through Paseo's MCP tools can use both.
- `SWITCHBOARD_ALLOWED=<label,label>` limits an agent's automatic switch to the listed accounts.
- `accounts.public.json`: read file for other tools with labels, switches and assignments only.
- README: "Integration for other tools".
- Fix: the plugin failed to load on newer Paseo versions ("Invalid timeline renderer kind"); the `/account` note now uses the kind `switchboard-note`.

## 0.1.0

First release.

- Several accounts per provider (Claude, Codex, Antigravity), each with an isolated config directory.
- Default account per provider; "Lock as default"; "Do not use automatically".
- Account per agent via `SWITCHBOARD_ACCOUNT`, `/account`, or agent label on later sessions.
- Automatic switch on limit with a configurable order.
- Privacy modes hide (default), mask, full, applied to screen, log, errors and diagnostics.
- State file with atomic writes and rotating backups.
- Decisions: Antigravity separation is experimental; usage display is deferred; a running session is not restarted by a switch.
