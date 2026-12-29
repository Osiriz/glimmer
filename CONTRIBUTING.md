# Contributing

Bug reports, fixes and new content sources are welcome. For anything bigger than a fix, please open an issue first, so nobody works for nothing.

## Set up

You need Node.js 22.12 or newer (24 or newer for `server/`). In the folder of this file, the same in PowerShell, WSL and Linux:

```
npm ci
npm start
```

No display is needed: a development build offers simulated displays in the port list, and the server runs with one as well. Setup of both packages, common tasks and pitfalls: [docs/onboarding.md](docs/onboarding.md).

## One app, two variants

Glimmer runs as a Windows app (Electron, `src/`) and as a Docker container on Linux (`server/`). **A new feature is built for both in the same pull request.** The only exception is a technical reason: it needs Windows or Electron, or makes no sense on a home server, like the Media Player. Say so in the issue before you start.

Put the logic where both can use it (`src/shared/`, `src/core/`, `src/sourcekit/`, `src/sources/<name>/`) and add only the wiring to each variant. A test compares the controls of both pages. The reasons are in [D99](docs/decisions.md#d99-one-app-in-two-variants-a-feature-is-built-for-both-2026-12-24).

## Before you open a pull request

1. Keep it to one topic and add tests for new behaviour ([docs/testing.md](docs/testing.md)).
2. Run the checks. The second line is for changes in `server/`, `src/core/`, `src/shared/`, `src/sourcekit/` or `src/sources/` and needs `npm ci` in `server/` once:

   ```
   npm run check
   npm run check:all
   ```

3. `check:all` does not open the page of the server. After a change to that page or to code it shares run `npm --prefix server run test:integration` (needs Docker, CI runs it too).
4. When a card looks different, take new reference pictures and look at them: `npm --prefix server run test:integration -- --update` (needs Docker).
5. Write what a user notices into [CHANGELOG.md](CHANGELOG.md) under `[Unreleased]`.
6. Use [Conventional Commits](https://www.conventionalcommits.org/) (`fix(weather): …`).

Please ask before you add a dependency. Code, comments and docs are in English; texts of the window need all four languages ([docs/i18n.md](docs/i18n.md)). The rest is in [docs/conventions.md](docs/conventions.md).

`AGENTS.md`, `CLAUDE.md` and `.github/copilot-instructions.md` hold the rules for coding agents. They are a compact summary for people, too. You are responsible for what you submit, however it was written.

## Never in an issue, a test or a picture

Real keys, tokens, addresses, names or places. Use made-up values. Vulnerabilities go to [SECURITY.md](SECURITY.md), not into an issue.

## License

Contributions are licensed under the GPL-3.0-or-later, like the project.
