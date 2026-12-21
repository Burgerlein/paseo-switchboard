# paseo-switchboard

An account switcher for [Paseo](https://paseo.sh) agents.

> **Status: work in progress.** Nothing is installable yet. This page is a placeholder
> while the first version is being written.

## What it will do

- Use **several accounts per provider** side by side: Claude, Codex and Antigravity.
- **Pick the account per agent**, and switch a running agent to another one.
- Set a **default account** per provider, and lock an account so it can never become the default by accident.
- **Switch automatically** when an account hits its usage limit, in an order you choose.
- **Take accounts out of the automatic switch.** An excluded account is only used when you pick it yourself, so a work account never takes over silently.
- **Privacy switch:** account addresses are hidden by default (only your own label is shown). You can mask them or show them in full, in the plugin settings.

## Install

Not yet. Once the first release is out, you will add the plugin in Paseo under
**Settings → Plugins** with this source:

```
git:https://github.com/Burgerlein/paseo-switchboard.git
```

## License

[MIT](LICENSE)
