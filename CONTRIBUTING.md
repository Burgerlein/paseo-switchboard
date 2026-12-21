# Contributing

- `npm install`, then `npm run typecheck` and `npm test` must pass before a pull request.
- The core (`shared/`) is pure logic: data in, data out, tested without mocks. Add a test with every rule change.
- Never test against a real Paseo home or real provider logins. Use a separate home (`paseo daemon start --home /tmp/switchboard-paseo` with its own port in that home's `config.json`) or unit tests.
- Use made-up accounts only ("work", "personal", `user@example.com`). No real addresses, tokens, local paths with user names, or company names in code, tests, issues or commits.
- Addresses must never reach logs, errors or diagnostics in the default privacy mode; keep `tests/` covering that.
- Commit messages: short, English, imperative.
