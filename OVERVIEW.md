Switchboard lets you keep several accounts per provider (Claude, Codex, Antigravity) and choose which one each agent uses. Every account gets its own isolated configuration folder, so logins never collide.

You set a default account per provider; new agents start there, and the default never changes on its own. When an account reaches a usage limit, an agent can move to the next account in an order you choose. Accounts marked "Do not use automatically" are skipped by that switch and only used when you pick them yourself. "Lock as default" keeps an account from becoming the default by accident.

Account addresses are hidden by default; only your own label is shown. You can mask or fully show them in the plugin settings, and the choice applies to the screen, log, errors and the copied diagnostics.

Each Claude account shows its usage (5-hour and weekly limits), read every few minutes; for this the plugin reads that account's login token and sends it only to Anthropic's usage endpoint (can be turned off). Accounts can be signed in from the settings. The plugin stores its state in a file under the Paseo home. Antigravity keeps one login per machine by default, so separating its accounts is experimental. Requires Paseo 0.22 or newer.
