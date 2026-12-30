# AGENTS.md

Rules and context for coding agents (Claude, GitHub Copilot, Cline, and others) working on **Glimmer**.
Where the display protocols come from is in the [credits](README.md#credits-and-license) and in `COPYRIGHT`; keep both and the copyright lines of the drivers.

Details live in `docs/`:

- [docs/architecture.md](docs/architecture.md) — processes, modules, data flow, IPC
- [docs/rendering.md](docs/rendering.md) — rendering to the USB display: Rev-A protocol, pixel diff, pacing, capture, session/reset, hardware findings
- [docs/conventions.md](docs/conventions.md) — code, naming, imports, errors, logging, git
- [docs/testing.md](docs/testing.md) — test strategy, forbidden patterns, coverage, manual E2E
- [docs/decisions.md](docs/decisions.md) — decisions, rationale, consequences. Long: find the entry in its contents list and read only that one
- [docs/onboarding.md](docs/onboarding.md) — setup, daily tasks, debugging, pitfalls
- [docs/releasing.md](docs/releasing.md) — version, changelog, package check, hardware test
- [README.md](README.md) — short presentation and installation; for users: [docs/user-guide.md](docs/user-guide.md), [docs/sources.md](docs/sources.md), [docs/troubleshooting.md](docs/troubleshooting.md), [docs/privacy.md](docs/privacy.md)
- [CONTRIBUTING.md](CONTRIBUTING.md) — how a contribution gets in

## Project overview

- **Purpose:** Windows-first Electron app that detects a Turing Smart Screen 3.5" (Rev. A, CH340 USB serial) or one of many other small USB displays (experimental, D101) and shows
  live content on it: a clock (the former test pattern is hidden but kept for the hardware test), a website, an image gallery, a Steam profile card, an OpenRouter usage card, an Unraid server status card, a weather forecast card, a LibreHardwareMonitor sensor card, an RSS feed list, a calendar card (the next events of ICS addresses and files), a Discord server card, a Pi-hole DNS statistics card, an AdGuard Home DNS statistics card, an Uptime Kuma card (the monitors of a status page), a Beszel card (a server of the user's own monitoring hub), a Custom API card (picked values of any JSON or XML API), a Media Player card (the track Windows reports as playing), plus an optional Content Source Switcher that rotates through the picked sources.
- **Use cases:** permanent tray app (autostart, auto-connect, auto-reconnect) that keeps the display updated.
- **Stack:** Electron 45, TypeScript 7 (`strict`), esbuild (bundling), Zod 4 and one native module (Media Player, D36) as the runtime dependencies, Vitest 5,
  oxlint, Prettier, electron-builder (NSIS + portable). Node >= 22.12, npm 11 (`packageManager` in `package.json`).
- **Entry points:** [src/main.ts](src/main.ts) (main process), [src/preload.ts](src/preload.ts) and
  [src/templatePreload.ts](src/templatePreload.ts) and [src/setupFramePreload.ts](src/setupFramePreload.ts) (sandboxed preloads), [src/renderer/renderer.ts](src/renderer/renderer.ts)
  (renderer), `src/sources/*/card/card.ts` (template page scripts). The build config is [scripts/build.mjs](scripts/build.mjs).
  The Docker variant has its own entry points in `server/src/server.ts` and `server/src/healthcheck.ts` (build: `server/scripts/build.mjs`).
- **Runtime:** desktop only, Windows is the tested platform. No server, database, Docker or `.env` files in the Electron app. CI:
  [.github/workflows/glimmer.yml](.github/workflows/glimmer.yml) (Windows, Node 22/24/26); a tag `vX.Y.Z` builds a draft release ([.github/workflows/release.yml](.github/workflows/release.yml)).
- **Docker variant (tested on one host; a seven-day run and other hosts are open):** `server/` is a second form of the app, a headless Node server for a container on a home server
  ([docs/docker.md](docs/docker.md) for users, reasons in D62 to D70). It serves an HTTP API with events (`server/src/http/`) and a configuration page (`server/web/`: one folder per source in `sources/<name>/` with the tested rules in `check.ts` and the form in `form.ts`, D93; the forms that the app shows too are in `src/sources/<name>/form/`, D112; more tested logic in `api.ts` and `view.ts`; thin DOM code in `web/ui/` and the `form.ts` files, excluded from coverage and checked in a browser). The page is behind a mandatory PIN (`server/src/auth/`, D107): everything but the login route and `/healthz` answers only with a session. The PIN and the other protections (host, origin and content-type checks, write-only secrets) are mandatory and must not be weakened. It is a package of its own (own `package.json`, lockfile, configs, tests, build,
  Linux CI [.github/workflows/glimmer-server.yml](.github/workflows/glimmer-server.yml)); `server/docker/` holds the Dockerfile, `compose.yaml` and `.env.example`; `server/pages/` holds the card pages that only the server has (the gallery, D67); `server/web/` is the configuration page (D69).
  The Electron app never reads `server/`, and nothing in `server/` may change the Electron build, its CI or its installer.

- **Website:** `site/` is the one-page site on GitHub Pages ([site/README.md](site/README.md), D111). It runs the card pages of `src/sources/` with invented data and imports from `src/`; nothing in `src/` or `server/` imports from it, and no package contains it.

## One app, two variants (binding, D99)

Glimmer is **one app in two variants**: Windows (Electron, `src/`) and Linux (Docker, `server/`). **Every new feature, option and fix is built for both in the same change**,
with the tests, texts and docs of both. It is not done while one variant lacks it.

- **Only exception:** a technical reason, so it needs Windows or Electron, or makes no sense on a home server (like the Media Player: nothing is played there). This is rare. Name the reason
  **before** you start and let the maintainer decide; never leave a variant out silently or note it only in the docs.
- **Shared code first:** put the logic into `src/shared/` (pure), `src/core/` (needs Node), `src/sourcekit/` or the source's own folder. `src/main/`, `src/renderer/` and `server/` hold only the wiring of their variant. Do not write the same logic twice.
- **Settings and buttons:** a control in `src/renderer/index.html` also belongs into `server/web/index.html`. `server/web/variants.test.ts` fails when it is missing; an entry in its list needs a technical reason.
- Such a change is checked with `npm run check:all`.

## Architecture (short)

- Three process kinds: **main** (Node/Electron APIs, secrets, network, files), **renderer** (UI, Web Serial, canvas,
  display pipeline), **template views** (isolated local HTML cards without network).
- **Display pipeline:** scene canvas -> `PixelDiff` (dirty regions) -> `SendLoop` (keeps only the newest frame) ->
  `PanelDriver` (one class per protocol in `src/shared/display/drivers/`, D101) -> Web Serial or WebUSB. Ask `capabilities`, never the model.
- **IPC:** every channel has a Zod argument schema in [src/shared/ipc.ts](src/shared/ipc.ts); typed bridges are in
  [src/shared/bridges.ts](src/shared/bridges.ts). Every handler checks the sender first. The card sources share one bridge and declare their channels in their own `ipc.ts` (D92).
- **State:** one mutable object, `state` in [src/renderer/state.ts](src/renderer/state.ts), what only one source remembers in its `options/state.ts`, and the connection's state machine in
  [src/renderer/connectionMachine.ts](src/renderer/connectionMachine.ts); settings in `settings.json`, owned by the main process or the server
  (one store for both, `src/core/settingsStore.ts`, D118; Zod-validated, per-field fallbacks); secrets only in the main process (`KeyStore`, OS encryption).
- **No routing, no auth system, no database.** "Authorization" means IPC sender checks and permission handlers
  ([src/core/security.ts](src/core/security.ts)).
- The update check (`src/core/updateCheck.ts`, both variants, D84, D103) is the only request without a source of the user: `GET https://api.github.com/repos/Osiriz/glimmer/releases/latest`, on by default, can be turned off, documented in [docs/privacy.md](docs/privacy.md); no other request of this kind without asking.
- External services: Steam Web API (official, user's own key; the avatars and game covers named in its answers come from Steam's static CDN, `https://*.steamstatic.com` only, fetched in the main process without redirects, at most 2 MiB each, handed to the card as data URLs),
  the user's own Unraid server (official GraphQL API, `POST <origin>/graphql`, user's own VIEWER API key; LAN-first, no self-signed-certificate bypass, redirects refused),
  Open-Meteo forecast API (`GET https://api.open-meteo.com/v1/forecast`, free, no API key, only the rounded coordinates are sent; non-commercial use, see D23) and Open-Meteo geocoding API
  (`GET https://geocoding-api.open-meteo.com/v1/search`, place search, the user-typed search term is sent, main process only, see D24) the web server of the user's own
  LibreHardwareMonitor (`GET http://<host>:<port>/data.json`, default `localhost:8085`, plain http only, `https://` accepted for a reverse proxy in front of it, optional Basic Auth with the user's own login; it may come up after the app, see D31)
  the feed addresses the user adds (RSS 2.0, RSS 1.0 or Atom, `GET <address>`, checked when added, redirects followed, own small reader without a dependency, see D32)
  the calendar addresses the user adds (iCalendar, `GET <address>`, `webcal://` asked over https, checked when added, redirects followed, own reader without a dependency, see D105)
  and Discord (official API with the user's own bot token: the gateway `wss://gateway.discord.gg` through Electron's `net.WebSocket` for live events, REST `https://discord.com/api/v10` for the gateway address, the server and channel lists and the newest message, avatars from `cdn.discordapp.com`; one server, no friends list, see D34)
  and Windows itself for the Media Player (no network: a worker thread reads the System Media Transport Controls through the `@coooookies/windows-smtc-monitor` library, see D36)
  the OpenRouter management API (`POST https://openrouter.ai/api/v1/analytics/query` for the daily and per-model totals and `GET https://openrouter.ai/api/v1/credits` for the balance, with the user's own management key in the `Authorization` header; redirects refused, see D39)
  the user's own AdGuard Home (`GET <origin>/control/stats`, `GET <origin>/control/stats/config`, `GET <origin>/control/status`, `POST <origin>/control/clients/search`, read-only; optional Basic Auth with the user's own login; plain http on the LAN, redirects refused, see D104)
  the user's own Uptime Kuma (the public JSON of a status page, no login: `GET <origin>/api/status-page/<slug>` and `GET <origin>/api/status-page/heartbeat/<slug>`, read-only; plain http on the LAN, redirects refused, see D106),
  the user's own Beszel hub (`POST <origin>/api/collections/users/auth-with-password` with the user's own login for a token, `POST <origin>/api/collections/users/auth-refresh`, then `GET <origin>/api/collections/<name>/records` for `systems`, `system_stats`, `system_details`, `containers` and `smart_devices`, read-only; plain http on the LAN, redirects refused, see D127),
  the one address the user enters for each own card of the Custom API source (`GET`, read-only, any JSON or XML; optional Basic Auth, header token or token in the address (D123); http or https, redirects refused, see D108)
  and the user's own Pi-hole (v6 REST API: `POST <origin>/api/auth` with the password for a session id, then `GET <origin>/api/stats/summary`, `/api/history`, `/api/stats/top_domains`, `/api/stats/top_clients`, `/api/stats/upstreams`, `/api/dns/blocking` with the header `X-FTL-SID`, `DELETE /api/auth` on stop; plain http on the LAN, see D35).

See [docs/architecture.md](docs/architecture.md).

## Repository conventions (essentials)

- Layout: `src/core/` (what the app and the server share and needs Node: gallery, key store, network and security helpers; no Electron, D77), `src/main/` (the Electron app's main process only), `src/renderer/` (renderer only), `src/shared/` (pure, no Electron/DOM imports; `display/`, `appearance/`, `content/`, `diagnostics/`, `app/`, `i18n/`), `src/sourcekit/` (what several content sources use, D88: pure files, `host/`, `card/` and `options/` like in a source),
  `src/sources/<name>/` (one folder per content source with its model, settings, texts, IPC channels, `host/`, `card/` and `options/`, D90, D92, and `form/` when both variants share its form, D112), with the table of all of them in `src/sources/registry.ts`, `server/` (the Docker variant, see above). Tests sit next to the source as `*.test.ts`.
- `server/` may use `src/shared/`, `src/sourcekit/`, `src/core/` and of a source everything but `options/` and `hostWindows/` (the page also uses `customapi/editor/`, which both variants share); its build fails when it reaches
  `electron`, `src/main/`, `src/renderer/`, `src/main.ts` or a preload (`server/src/build/boundary.ts`). One exception, named file by file: the page bundle
  (`server/web/`) may import `src/renderer/i18n.ts`, `controls/modalDialog.ts` and `controls/badgeList.ts`, and its build puts the app's
  `src/renderer/styles.css` (with the `editor/editor.css` of the sources) in front of `server/web/web.css` (D72); everything those files import is still checked. The server reads `LANG` (not a
  UI language variable) for its own texts; settings of the app belong on the page, `.env` and the compose files hold host details only. Electron changes the server needs are separate changes
  that keep the Electron app working on their own. A new content source also gets a row in `server/src/sources/sourceTable.ts` (available, or
  unavailable with a reason) and, when available, a form, shared with the app in `src/sources/<name>/form/` (D112; it does not compile without one).
- **A content source never imports from another content source** (D88, checked by `src/sources/imports.test.ts`): what a second one needs moves to `src/sourcekit/`, what the app itself needs too (colour wheel, card style, accent palette) to `src/shared/appearance/`.
- A source module (`src/sources/<name>/host/ipc.ts`) takes the `SourceEnvironment` (`src/sourcekit/host/sourceEnvironment.ts`) as a parameter and never imports
  `electron` (D64); only `src/sources/mediaplayer/hostWindows/` is Electron-bound.
- Names: camelCase file names (`keyStore.ts`); a DOM-free view model is `xxxView.ts`, DOM-free decisions `xxxLogic.ts`.
- **Imports: relative, without file extension** (`"../shared/ipc"`, not `"../shared/ipc.js"`). Use `import type` for types.
- **Language: English for code, comments, JSDoc, logs and docs.** The app window is translated (English, German, French and Spanish,
  [docs/i18n.md](docs/i18n.md)): UI text goes into the catalogue `src/shared/i18n/locales/en.ts`, `de.ts`, `fr.ts` and `es.ts` and is used with `t("key")` or
  `data-i18n` in `index.html`; German, French and Spanish text exist only in `locales/de.ts`, `locales/fr.ts` and `locales/es.ts`, the texts of a content source in its `texts.ts`. No `t()` at module level. The cards on the display stay English for now.
- **JSDoc is mandatory** on every exported function, class and arrow-function constant (`@param`/`@returns` with
  descriptions, no types in JSDoc). Enforced by `npm run lint`.
- Errors: throw `Error` (or a typed error with `kind`/`status`); never include secrets, URLs or personal data in messages or logs.
- Logging: the `Logger` from `src/shared/diagnostics/logger.ts`; notice/warn/error are persisted, debug/info are console-only. `notice` is only for the start of the app, the end of a logged outage and sleep/resume (D95).
- Git: Conventional Commits (`feat(scope): ...`, `fix:`, `refactor:`, `build:`, `chore:`, `docs:`, `perf:`, `release:`).
  Branches `feature/*`, `fix/*`. Pull requests: [CONTRIBUTING.md](CONTRIBUTING.md); releases follow [docs/releasing.md](docs/releasing.md) and every user-visible change goes into [CHANGELOG.md](CHANGELOG.md) under `[Unreleased]`.
- **New display:** the checklist is in [docs/onboarding.md](docs/onboarding.md) ("Add a display").
- **New content source:** it must also be added to the Content Source Switcher (settings dialog, drag-and-drop badges). That happens through its name in `src/sources/names.ts` and its title `mode.<name>` (badge label) in its `texts.ts`; `ScreenModeSchema` is in
  `src/shared/settings.ts`; the checklist is in [docs/onboarding.md](docs/onboarding.md) ("Add a content source"), including the rate-limit protection of D25.
- **Forbidden/unwanted:** `any`, `!` outside proven-bounds indexed access in hot loops (as in `pixelDiff.ts`), `@ts-ignore`,
  lint-disable comments (none exist today), `innerHTML`/`eval` (none exist today), new dependencies,
  `nodeIntegration`, disabling `sandbox`/`contextIsolation`, IPC channels without a Zod schema and sender check,
  secrets in the renderer or in logs, assertions on UI wording in tests, committing `dist/`, `coverage/`, `release*/`.

See [docs/conventions.md](docs/conventions.md).

## Development

Run everything from the root of the repository.

| Task                             | Command                                                                                                  |
| -------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Install                          | `npm ci` (CI) or `npm install`                                                                           |
| Build + run                      | `npm start` (runs `npm run build`, then `electron .`)                                                    |
| Build only                       | `npm run build` (clean, typecheck, esbuild, copy assets)                                                 |
| Watch build                      | `npm run build:watch` (+ `npx tsc --noEmit --watch` for types)                                           |
| Typecheck                        | `npm run typecheck` (main, renderer, tests, website: four tsconfigs)                                     |
| Website                          | `npm run start:site` (http://localhost:4173/) / `npm run build:site` (output in `site/dist/`)            |
| Lint                             | `npm run lint` (oxlint `--deny-warnings` + `scripts/check-jsdoc.mjs`)                                    |
| Format                           | `npm run format` / `npm run format:check` (Prettier)                                                     |
| All checks                       | `npm run check` (app) / `npm run check:all` (app and `server/`)                                          |
| Tests                            | `npm test` / `npm run test:watch` / `npm run test:coverage`                                              |
| Mutation tests                   | `npm run test:mutation` (StrykerJS, the changed files only; `-- --all` for a release, takes long)        |
| Mutation tests, server           | `npm run test:mutation:server` (from this directory, same options)                                       |
| Release test run                 | `npm run test:release` (`test:coverage`, both mutation runs; at a release, before `npm run dist`)        |
| Windows packages                 | `npm run dist` / `npm run dist:portable` (output in `release/`)                                          |
| App icon (PNG + ICO)             | `npm run build:icons` (renders `assets/app-icon.svg`; run after changing the SVG)                        |
| RGB565 conversion, byte for byte | part of `npm test` (`rgb565.golden.test.ts`); regenerate the fixture with `scripts/gen-rgb565-golden.py` |

Debugging: `electron . --remote-debugging-port=9222` (VS Code configs in the tracked `.vscode/launch.json`), log file
`%APPDATA%\Glimmer\logs\Glimmer.log`. See [docs/onboarding.md](docs/onboarding.md).

**Before you call a change done, run:** `npm run check` (`typecheck`, `lint`, `format:check` and `test:coverage` in this order).
For a change in `server/`, `src/core/`, `src/shared/` or `src/sourcekit/` run `npm run check:all`, which adds the same four scripts of `server/` (needs `npm ci` in the root and in `server/` once; `npm run build` in `server/` runs the boundary check).
`check:all` does not open the page of the server: after a change to `server/web/`, to code that page shares or to a card also run `npm --prefix server run test:integration` (needs Docker; without it see [docs/testing.md](docs/testing.md), section 10), or say that it did not run.
CI runs the same scripts, plus the integration tests, `npm run build` and `npm audit` (`--omit=dev --audit-level=moderate`, and `--audit-level=high` for the full tree). No Python is needed.

**"Full test run"** (usually asked for after a finished feature) means `npm run check` over the **whole project and every test, not only the changed files**; with a change in `server/`, `src/core/`, `src/shared/` or `src/sourcekit/` it means `npm run check:all`. Report the real result of each step. It does **not** include mutation testing or `npm run test:release`: those take long and run only when the maintainer asks for them by name and as a step of the release ([docs/releasing.md](docs/releasing.md)). Do not start them on your own after a feature.

## Testing (essentials)

- Vitest (`environment: "node"`, no jsdom, no Electron). Unit tests for logic; wiring that needs Electron/DOM/Web
  Serial is tested against fakes (mocked `electron`, fake `SerialPort`). Pure decisions are extracted into DOM-free modules.
- Coverage thresholds are 100 % (statements, branches, functions, lines) for every file under `src/` except the grouped,
  commented `exclude` list in [vitest.config.mts](vitest.config.mts) (code that needs a real DOM). **A new file counts by default and must
  reach 100 %;** only thin DOM code may be added to the exclusions, after its logic was extracted and tested.
- Cover happy path, edge cases, error paths and hostile input (malformed, oversized, wrong types, unexpected URLs/paths).
- **Never assert UI wording** (labels, status text, messages). Assert stable codes (`kind`, `reason`, `badgeState`),
  data (numbers via `digitGroups`), structure, or that something throws (`toThrow()`). Helpers: [src/testUtils.ts](src/testUtils.ts).
- Mock by injecting dependencies (`fetchFn`, `fs`, `safeStorage`, clock); use `vi.hoisted` + `vi.mock` for renderer modules.
- E2E exists only as manual CDP scripts (`scripts/cdp-*.mjs`, need a running app). Mutation testing: StrykerJS, run at a release (`npm run test:release`, before `npm run dist`) or by hand on the changed files (`npm run test:mutation`), never on the whole project in between, not part of CI and not part of the checks after every change (see [docs/testing.md](docs/testing.md), "Mutation testing").

See [docs/testing.md](docs/testing.md).

## Security and quality rules

- **TypeScript:** `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`,
  `erasableSyntaxOnly` (no enums, no namespaces, no parameter properties). Derive types from Zod schemas (`z.infer`).
- **Input validation:** all IPC arguments via `parseIpcArgs`/`tryParseIpcArgs`; all data from outside (saved files, HTTP
  responses, IPC results in the renderer) via Zod; renderer-supplied paths and URLs are re-validated in the main process
  (`security.ts`: http/https only, no credentials, no UNC paths, realpath sandbox for the gallery).
- **Secrets:** Steam key, OpenRouter management key, Unraid API key, LibreHardwareMonitor login and AdGuard Home login (`user:password` each, optional), Discord bot token, Pi-hole password (or app password), Beszel login (`email:password`) live encrypted (`safeStorage`) in `userData/*.bin`, are never sent to the
  renderer, never logged, never persisted in plain text. No environment variables are used, except `PORTABLE_EXECUTABLE_DIR` and `PORTABLE_EXECUTABLE_FILE` (set by the portable launcher, read only in `main/portableData.ts` and `main/autostart.ts`). The server reads its own variables, only in `server/src/config/env.ts` (D63), and the secrets it takes from the environment (`<NAME>` or `<NAME>_FILE`), only in `server/src/secrets/secretSeed.ts` (D67). The Unraid server URL is an ordinary setting and is re-validated in main (`normalizeUnraidUrl`: http/https, no credentials, origin only).
  The LibreHardwareMonitor host and port are ordinary settings and are re-validated in main (`normalizeLhmEndpoint`: host name or IP with an optional `http://`/`https://`, origin only, fixed `/data.json` path).
  The Weather source has no secret (Open-Meteo needs no key); the picked place is an ordinary setting, is re-validated in main (the `weather:start` schema) and neither it nor the search term is ever logged.
  The Discord server and channel are ordinary settings (`discordGuildId`, `discordChannelId`: IDs only, re-validated in main by the `discord:start` schema); member names and messages are never logged.
  The Media Player has no secret; its only setting is the priority option `mediaplayerPriority` (D46); titles, artists, albums and covers are only shown, kept in memory and never logged, and a cover is accepted only when its first bytes name an image type and it is at most 3 MiB (D36).
  The Pi-hole address is an ordinary setting (`piholeUrl`) and is re-validated in main (`normalizePiholeUrl`, same rules as the Unraid URL: http/https, no credentials, origin only) with every `pihole:start`; the session id lives in memory only and domain and client names are never logged.
  The AdGuard Home address is an ordinary setting (`adguardhomeUrl`) and is re-validated in main (`normalizeAdguardhomeUrl`, same rules) with every `adguardhome:start`; domain, client and upstream names are never logged.
  The Uptime Kuma source has no secret: the address of the status page is an ordinary setting (`uptimekumaUrl`), is reduced to its origin and the name of the page and re-validated in main (`parseStatusPageUrl`) with every `uptimekuma:start`; the address and the names of the monitors are never logged, their URLs are dropped on receipt.
  The Beszel address and the id of the picked server are ordinary settings (`beszelUrl`, `beszelSystem`) and are re-validated in main (`normalizeBeszelUrl`, same rules as the Unraid URL; the id by the `beszel:start` schema); the token lives in memory only, and the names of servers and containers are never logged.
  The Custom API keeps the address and login of each own card as **one** encrypted record (`customapi-connection.bin` for the first card, else `customapi-<id>.bin`; `src/sources/customapi/connection.ts`), so a login never goes to another address; it is checked again with every use (`readConnection`; the server refuses loopback, both variants link-local). The cards (`customapiCards`, each with a content mode `customapi:<id>`, D110) are an ordinary setting; the server page changes them one by one over `POST /api/own-card`. The address, names, paths and values are never logged. `customapi:sample` answers with values of the API and is for the editor only (D108).
  The calendar addresses and the imported calendar files count as secrets: one encrypted file each (`calendar-<id>.bin`, `src/sources/calendar/host/store.ts`), never handed out again and never logged; the settings (`calendarList`) hold only id, kind and name, and an id is checked by `CalendarIdSchema` before it becomes part of a file name (D105).
  The RSS source has no secret either: the feed addresses are an ordinary setting (`rssFeeds`; an address can carry a private token, so it is never logged or put into an error), are checked by `rss:check` before they are saved and re-validated in main (`normalizeFeedUrl`) with every `rss:start`.
- **Authorization:** `ipcMain` handlers must call the main-renderer check (`isMainRenderer`, which verifies sender
  webContents and frame URL). Template pages may only send `template:rendered`. Permissions: only `serial`, `usb` (devices of the vendors `1cbe` and `4e58` only, D101, D134) and `hid` (devices with exactly the USB IDs `0416:5302` (D136), `264a:2347`, `2516:023a` or `1d6b:0103` (D139), and the seven Corsair caps `1b1c:0c39`, `0c33`, `0c4e`, `0c43`, `0c42`, `0c55`, `0c57` (D140); AIGO's name is checked again before anything is sent) for the main renderer.
- **Injection/XSS:** templates render API data via `textContent`, never `innerHTML`; strict CSP in every HTML file.
- **Dependencies:** production dependencies are `zod` and `@coooookies/windows-smtc-monitor` (prebuilt native N-API module of the Media Player, an approved exception, D36); do not add further runtime dependencies without asking.
  The server package has its own runtime dependencies `serialport`, `usb` (native, pinned, D101), `playwright-core` (pinned) and `pngjs` (D62); it uses the Electron package's development tools and zod and adds none of its own. `npm audit --omit=dev` must stay clean.
  Electron fuses are set in `package.json` (`build.electronFuses`); do not weaken them.
- Brightness is capped at 60 % (`BRIGHTNESS_MAX`) to protect the panel. Never raise it.

## How agents should work

1. **Read context first** (this file, the relevant `docs/` page, the modules you touch and their tests), then plan, then make the smallest change.
2. Follow existing patterns; do not refactor unrelated code; do not add dependencies.
3. Add or adjust tests with the change; run the verification commands above and report their real output.
4. Never invent results, commands, env vars or business rules; mark unknowns as such.
5. **No commits, pushes, deployments or destructive actions without an explicit instruction.** Do not touch `dist/`, `coverage/`, `release*/`.
6. Use Context7 (MCP) for current documentation of Electron, Zod, Vitest, esbuild, TypeScript, electron-builder, oxlint
   before using or changing their APIs (versions are very recent; training data may be outdated).

## Open questions

- CI builds a release as a draft; testing and publishing it stay manual ([docs/releasing.md](docs/releasing.md)).
- Code signing is deliberately skipped (see [docs/releasing.md](docs/releasing.md), section 6).
- Only Windows is tested; Linux and macOS behavior is UNCLEAR.
- OpenRouter: the usage statistics need a management key (a normal key gets 403, D39).
- Unraid: self-signed certificates and remote access beyond a reachable, validly certified origin are not implemented (possible future opt-in, D21/D22).
- Weather: Open-Meteo's free API is meant for non-commercial use with attribution; check its current terms before distributing the app.
- LibreHardwareMonitor: its web server has no https of its own (only through a user's reverse proxy at the root path, trusted certificate, no self-signed bypass), so a login to another PC over http is sent unencrypted; the `data.json` format is not a documented API and its sensor names differ between versions (D31).
