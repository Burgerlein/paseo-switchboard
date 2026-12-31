# paseo-switchboard

An account switcher for [Paseo](https://paseo.sh) agents. Use several accounts per provider (Claude, Codex, Antigravity) side by side, pick the account per agent, and let agents move to the next account when one hits its limit, without ever jumping to an account you want to keep out of that.

> Status: **0.1.0**, early. The logic is covered by tests with made-up accounts. See [Known limits](#known-limits) and [Verified vs. not verified](#verified-vs-not-verified).

## Features

- **Several accounts per provider.** Add, name and remove accounts. Each account gets its own isolated configuration directory, so logins do not collide.
- **Account per agent.** Pick the account in the composer before you create an agent; running agents show a pill with their account and usage (`work · 42 %`) that switches it. Also `/account <label>`, an agent label or `SWITCHBOARD_ACCOUNT`.
- **Default account per provider.** New agents start there. The default only changes when you change it.
- **Automatic switch at a limit** ("5-hour limit reached" and similar), in an order you choose.
- **Keep accounts out of the automatic switch.** Per account: *Do not use automatically* (never chosen by the switch, only when you pick it yourself) and *Lock as default* (can never become the default by accident). Example: a work account and a private one, and a limit must not silently move you to the work account.
- **Privacy switch.** Addresses are hidden by default. See [Privacy](#privacy).
- **Usage per account (Claude).** Bars for the 5-hour and weekly limits with reset times, read one account at a time every 10 minutes by default (5–60). On rate limits or errors the last value stays and reads slow down. Antigravity through `agy usage`, Codex through `codex app-server`; both use their own login, the plugin reads no token for them.
- **Sign in from the settings.** *Sign in* runs the provider's login command (`claude auth login`, `codex login`, `agy login`) with the account's own login folder in a background terminal and shows it inside the settings: a browser opens the login page, and there is a link and a field for the code. Without a workspace, the command is copied instead.

## Install

In Paseo open **Settings → Plugins** and add this source:

```
git:https://github.com/Burgerlein/paseo-switchboard.git
```

or from a terminal: `paseo plugin install git:https://github.com/Burgerlein/paseo-switchboard.git`. Plugins run unsandboxed on the daemon host; read the code first if in doubt.

## Add an account

1. Open **Settings → Accounts** (this plugin's screen), section **Add account**.
2. Choose the provider, give the account a label such as `work` or `personal`. The address is optional; it is only used to detect that you added the same login twice.
3. Log in once with the account's own directory. The directory is `<paseo home>/switchboard/accounts/<provider>-<label>`. For Claude, for example:
   ```
   CLAUDE_CONFIG_DIR="<paseo home>/switchboard/accounts/claude-work" claude
   ```
   then `/login`. Codex uses `CODEX_HOME` the same way.

The plugin never copies or reads these logins; the provider CLI does.

## Set the default

In **Accounts**, press *Make default* on an account. New agents of that provider then use it. With no default, agents use the provider's own login as if the plugin were not installed. Lock an account with *Lock as default* to prevent it from ever becoming the default.

## Choose the account for an agent

- **New agent:** pass `SWITCHBOARD_ACCOUNT=<label>` in the agent's environment, e.g. `paseo run --env SWITCHBOARD_ACCOUNT=work ...`. Without it, the default is used. An explicit choice is honoured even for accounts marked *Do not use automatically*.
- **New agent in the app:** the composer shows an *Account* choice (Default plus your accounts with their usage). It is stored on the agent and applied when it is created.
- **Running agent:** press the account pill above the composer and pick another account, or type `/account` to list accounts, `/account <label>` to pick one, `/account default` to release. An idle agent's session is reopened on the new account at once; a working agent switches at its next session.
- **Label:** an agent label `switchboard.account=<label>` (e.g. `paseo run --label switchboard.account=work`) is read on every session open, including creation (Paseo 0.22).

## Automatic switch and the exclusion list

When a turn fails with a limit message, the agent is assigned the next account in your order. Rules:

- Accounts with *Do not use automatically* are never chosen. If no other account is left, nothing happens; the agent stays where it is.
- The account that just ran out and accounts already tried are skipped.
- The default account is never changed by a switch.
- With *Continue on the new account at once* (default), the session is reopened on the new account right away and the agent is asked to continue; Claude's conversation is carried over by copying that working directory's session files into the new account's folder (missing or newer files only, nothing deleted). Off: the new account applies when the session next starts.
- Accounts already at 100 % in a window are skipped.

Order is set with *Move up* per account. Accounts not in the order follow in the order they were added. The whole feature can be turned off in the same screen.

## Integration for other tools

Orchestrators and runners can use Switchboard without its screen. The contract is also described in the agent-stack repository (`contracts/accounts.md`).

**Environment of a new agent** (read in the `agent.session_open` hook, removed before the provider starts):

| Variable | Effect |
| --- | --- |
| `SWITCHBOARD_ACCOUNT=<label>` | The agent starts on this account (label or id, case-insensitive). The choice is remembered for the agent, so the automatic switch knows where it runs. An assignment that already exists (from `/account` or an earlier switch) wins on later sessions. Unknown labels fall back to the default. |
| `SWITCHBOARD_ALLOWED=<label,label>` | The automatic switch of this agent may only use these accounts, in the configured switch order. "Do not use automatically" still applies. Unknown labels are ignored; if none is known or none is left, the agent is not switched. Without the variable, all allowed accounts qualify. |

Example: `paseo run --env SWITCHBOARD_ACCOUNT=work --env SWITCHBOARD_ALLOWED=work,spare ...`

**Spawning agents from an agent.** Paseo's MCP tool `create_agent` takes labels but no environment, so use labels:

```json
{ "title": "…", "provider": "claude/…", "initialPrompt": "…",
  "labels": { "switchboard.account": "auto", "switchboard.allowed": "work,spare" } }
```

- `switchboard.account`: a label such as `work`, or `auto` for the freest account: allowed for the automatic switch, not at a limit, lowest usage (unknown usage counts as half full). The choice is made at the first session and kept.
- `switchboard.allowed`: same as `SWITCHBOARD_ALLOWED`, for the automatic switch and for `auto`.
- From the CLI: `paseo run --label switchboard.account=auto …` or `--env SWITCHBOARD_ACCOUNT=auto`.

**Read file.** On every change Switchboard writes `<Paseo home>/switchboard/accounts.public.json` atomically:

```json
{
  "schema": 1,
  "accounts": [
    { "provider": "claude", "label": "work", "isDefault": true, "excludeFromAuto": false, "lockedAsDefault": false }
  ],
  "assignments": { "<agent id>": "work" }
}
```

It never holds addresses, organisations, directories or account ids. `assignments` lists agents pinned to an account (by `/account`, `SWITCHBOARD_ACCOUNT` or the automatic switch); other agents use the default. Labels are unique per provider, not across providers. `schema` changes only on incompatible changes.

**At a limit:** when a turn ends with a limit message, the agent is pinned to the next account in the switch order, skipping its current account, "Do not use automatically" accounts and accounts outside `SWITCHBOARD_ALLOWED`. The new account applies from the agent's next session; the running process is not restarted. The default never changes. `accounts.public.json` shows the new assignment right away.

## Privacy

Account addresses, organizations and ids are sensitive, especially in screenshots and shared bug reports. In **Settings → Accounts → Privacy** each user chooses:

| Mode | Shows |
| --- | --- |
| **Hide** (default) | Only your label, such as `work`. |
| **Mask** | `t***@example.com`, organization shortened. |
| **Show in full** | Everything. |

The setting applies to the screen, the log, error messages and the **Copy diagnostics** button. Diagnostics never contain tokens, and no unredacted address unless you chose *full*. Addresses are only compared to detect duplicate accounts and are never written to the log. Tests with made-up addresses check that none appears in the screen data, log text, errors or diagnostics in the default mode.

## Security

- State is a JSON file at `<paseo home>/switchboard/state.json` (mode 0600), written atomically with up to five rotating backups. It holds labels, directories, flags and, if you entered them, addresses. **No tokens or passwords.**
- Provider logins stay in each account's own directory, managed by the provider CLI.
- **Usage reads (Claude, on by default):** to show live usage, the plugin reads the account's Claude login token (macOS keychain entry of that account's folder, or its `.credentials.json`) and sends it only to Anthropic's usage endpoint (`api.anthropic.com/api/oauth/usage`). The token stays in memory for that one request; it is never stored, logged, refreshed or written back. Turn *Read usage live* off to stop this; the plugin then only shows Claude Code's own cached value from the account's `.claude.json`.
- Otherwise the plugin makes no network requests and does not change your global `~/.claude` or `~/.codex`.
- It sets environment variables for new sessions (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, ...) and writes `accounts.public.json` (labels and switches only, see [Integration for other tools](#integration-for-other-tools)).

## Known limits

- **Claude / Codex:** isolation uses `CLAUDE_CONFIG_DIR` (plus `CLAUDE_SECURESTORAGE_CONFIG_DIR`) and `CODEX_HOME`. On macOS, Claude may keep a login in the keychain; whether the second variable fully separates it is not verified here.
- **Antigravity:** the CLI keeps one Google login per machine by default (OS keyring entry), and per-account directories are an open feature request upstream. The plugin passes `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` and a private `HOME`, a workaround reported by the community. **Experimental and unverified;** it may not separate accounts.
- **Switching a running agent** reopens its session when it is idle; a working agent switches at its next session. Claude's history is copied for the agent's working directory; Codex and Antigravity conversations are not carried over yet.
- **Limit detection** relies on message text and may miss new wordings.
- **Usage** is shown for Claude only. A login token that expired while the account was idle is not refreshed by the plugin; the screen then shows Claude Code's last cached value until the account is used or signed in again.

## Verified vs. not verified

Tested with made-up accounts only: all account, default, lock, exclusion, order and switch rules (unit tests); state file recovery; privacy output; plugin loading, RPC, state file and environment injection in an isolated Paseo daemon. Not tested with real logins: actual login separation per provider, real limit messages, Antigravity.

**`paseo run --env` (0.2.0, Paseo 0.13.2, separate Paseo home and daemon, made-up accounts `work` and `personal`, default `personal`):** `paseo run --provider claude --env SWITCHBOARD_ACCOUNT=work --env SWITCHBOARD_ALLOWED=work,personal ...` **does** arrive in the `agent.session_open` hook under `request.env` on creation. The plugin logged the start on `work`, pinned the agent to `work`, stored the allowed list, and `accounts.public.json` showed the assignment. The spawned Claude process had `CLAUDE_CONFIG_DIR` and `CLAUDE_SECURESTORAGE_CONFIG_DIR` set to the `work` directory and no `SWITCHBOARD_*` variables; it reported "Not logged in", as expected for an empty account directory. Not checked there: a real limit and the switch that follows, a resumed session, Codex and Antigravity. If `paseo run` is called from inside a Paseo agent, unset the caller's `PASEO_*` variables first, or it tries to use the caller's workspace.

**Switch inside a session (Paseo 0.22.1, separate Paseo home, made-up accounts `a` and `b` with a made-up history file):** after changing the agent's account and calling `reload()`, the session was reopened on `b` within half a second, and the plugin copied the working directory's session files from `a` to `b`. Not checked: a real usage limit, and whether Claude actually resumes the copied conversation with a real login.

**Switch from the composer menu (same setup):** the server-side switch answered "Switched to a. Session reopened on the new account."; after the next message the Claude process ran with account `a`'s folder.

## Troubleshooting

- `paseo plugin logs paseo-switchboard` shows the plugin log (already redacted).
- An agent uses the wrong account: check **Accounts** for the default, and that the agent has no `/account` assignment.
- A corrupt state file is replaced by the newest backup automatically.
- Use **Copy diagnostics** in bug reports; it is redacted.

## Development

```
npm install
npm run typecheck
npm test
```

See [CONTRIBUTING.md](CONTRIBUTING.md). Test against a separate Paseo home, never your real one.

## Thanks

[ZeroSub](https://github.com/kapybara-org/zerosub) (MIT) solves a similar problem and was read for inspiration. This plugin is separate code.

## License

[MIT](LICENSE). German version: [README.de.md](README.de.md).
