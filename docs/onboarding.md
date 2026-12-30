# Onboarding

A short path from clone to a verified change. Rules are in [../AGENTS.md](../AGENTS.md).

## 1. Setup

Prerequisites: Node >= 22.12 (developed with Node 26), npm 11, Windows (tested platform for the app; Linux/macOS untested, except that the `server/` package builds and tests on Linux in CI). A Turing Smart Screen 3.5" (Rev. A,
CH340 USB) is only needed to see real output; unit tests need no hardware. Python is only needed to regenerate two test fixtures.

```
git clone https://github.com/Osiriz/glimmer.git
cd glimmer
npm ci            # or: npm install
npm run build     # clean + typecheck + esbuild + copy assets
npm start         # build, then launch Electron
```

### The Docker variant (`server/`)

`server/` is a package of its own and needs Node 24 or newer. It uses the tools and `zod` of the app's package, so install that one first. The commands are the same in PowerShell, WSL and Linux:

```
npm ci
cd server
npm ci
npm run build
```

It runs without Docker and without a display: a simulated one writes what it shows into `simulated.png` in the data folder. The Chromium that draws the cards has to be installed once (`npx playwright-core install chromium-headless-shell`, in `server/`).

```powershell
# PowerShell
$env:DISPLAY_PATH="simulated:3.5"; $env:DATA_DIR="$env:TEMP\glimmer-data"; npm start
```

```sh
# WSL and Linux
DISPLAY_PATH=simulated:3.5 DATA_DIR=/tmp/glimmer-data npm start
```

Then open <http://localhost:8080/>. The checks are the same four scripts as in the app (`typecheck`, `lint`, `format:check`, `test:coverage`), run in `server/`; from the app's folder `npm run check:all` runs those of both packages. Prettier of the app skips `server/`, so format it there. The tests in a real browser are described in [testing.md](testing.md), section 10.

### Scripts

| Command                           | What it does                                                                                              |
| --------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `npm run build`                   | Clean `dist/`, typecheck, bundle main/preload/renderer/templates with esbuild, copy assets                |
| `npm run build:prod`              | Same, minified (used by `dist`)                                                                           |
| `npm run build:watch`             | esbuild in watch mode (no typecheck)                                                                      |
| `npm start`                       | `build`, then `electron .`                                                                                |
| `npm run typecheck`               | `tsc` for main, renderer and tests (three tsconfigs)                                                      |
| `npm run lint` / `lint:fix`       | oxlint (`--deny-warnings`) plus `scripts/check-jsdoc.mjs` (JSDoc required on exports)                     |
| `npm run format` / `format:check` | Prettier write / check (also covers Markdown and JSON)                                                    |
| `npm test` / `test:watch`         | Vitest unit tests (`src/**/*.test.ts`)                                                                    |
| `npm run test:coverage`           | Vitest with v8 coverage; 100 % thresholds on every file except the wiring excluded in `vitest.config.mts` |
| `npm run dist` / `dist:portable`  | Windows installer (NSIS) and portable build into `release/`                                               |

CI ([.github/workflows/glimmer.yml](../.github/workflows/glimmer.yml)) runs typecheck, lint, format check, tests with coverage (including the byte comparison of the RGB565 conversion), build and `npm audit` on Windows with Node 22, 24 and 26.
Python is not needed. `scripts/gen-rgb565-golden.py` and `scripts/gen-panel-golden.py` regenerate the fixtures of the byte comparisons; how is written in the scripts.

### Project structure

```text
src/
  main.ts, preload.ts, templatePreload.ts, setupFramePreload.ts   entry points (main process and sandboxed preloads)
  core/        what the app and the Docker server share: gallery, key store, network and security helpers (no Electron)
  main/        main-process modules of the app: windows, tray, logging
  renderer/    UI, Web Serial connection, scene canvas, render loop, settings
  shared/      pure, tested logic: display/ (protocol, RGB565, pixel diff, send loop), appearance/, content/, diagnostics/, app/, i18n/, schemas
  sources/     one folder per content source: model, view, host/, card/, options/ (D90); registry.ts is the table of all
  sourcekit/   what several content sources use, with host/, card/ and options/ like a source (D88)
  setupFrame/  the frame page of the website's setup window (its scrollbars)
server/        the Docker variant: Node server, configuration page, Dockerfile
scripts/       build, asset copy, JSDoc check, CDP test and benchmark scripts
docs/          architecture, conventions, testing, decisions, onboarding
```

## 2. Daily loop

1. Edit code in `src/`.
2. `npm run typecheck && npm run lint && npm test` while working; `npm run format` before finishing (Prettier also checks Markdown and JSON).
3. Run the app: `npm start`. Quit it via **tray -> Quit** before starting another one (single-instance lock; a second start only focuses the old window).
4. Before you finish: `npm run check`, or `npm run check:all` when the server can use the changed code ([CONTRIBUTING.md](../CONTRIBUTING.md)).
5. **`check:all` does not open the page of the server.** After a change to that page, to code it shares or to a card also run `npm --prefix server run test:integration` (needs Docker; [testing.md](testing.md), section 10, says how to run one file without it). CI runs it in the job "Docker image".

Faster rebuilds: `npm run build:watch` plus `npx tsc --noEmit --watch`. Restart Electron to load a new bundle.

## 3. Common tasks

### Add an IPC channel

1. Add the argument tuple to `IpcArgsSchemas` in [src/shared/ipc.ts](../src/shared/ipc.ts) (and a result schema if data flows back).
2. Add the method to the bridge interface in [src/shared/bridges.ts](../src/shared/bridges.ts) and implement it in [src/preload.ts](../src/preload.ts).
3. Register the handler in main (`ipcMain.handle` or `.on`): sender check first (`isMainRenderer`), then `parseIpcArgs`/`tryParseIpcArgs`.
4. A channel of a card source goes into the source's own folder instead: its schema into `ipc.ts`, its call into `options/bridge.ts`, its handler into `host/ipc.ts` with `shared.handle`/`shared.on`, which check the sender and the arguments (D92).
5. Parse results in the renderer with Zod. Add tests for the schema (`ipc.test.ts`) and any new pure logic.

### Add a content source (like Steam, OpenRouter, Unraid, Weather, LibreHardwareMonitor, RSS, Calendar, Discord, Pi-hole, AdGuard Home, Uptime Kuma, Beszel, Custom API or Media Player)

Everything of the source goes into one folder, `src/sources/<name>/` (D90). Pi-hole (`src/sources/pihole/`) is the example to follow.

Start with the name in `src/sources/names.ts`; the compiler then asks for every line below that it can check.

1. Pure part, each in its own file of the folder:
   - `model.ts`: response and card schemas and the mapping; `view.ts`: what the card shows (without zod, D89); `intervals.ts`: how often it refreshes (without any import, the card page bundles it).
   - `settings.ts`: its saved settings. Every field has a default and starts with the name of the source; a field name never changes once it is released.
   - `ipc.ts`: the schemas of its channels: `cardChannels`, `secretChannels` if it keeps a secret, `<name>:start` and its special ones.
   - `start.ts`: the arguments of `<name>:start` and `<name>:setStyle` from the saved settings and the colours, for both variants, with a row in `src/sources/start.test.ts`. A source that only hands over a setting as it is needs none (D116).
   - `texts.ts`: its texts in all four languages, with the title `mode.<name>` (see [i18n.md](i18n.md)).
   - `source.ts`: its description: page folder, card schema, settings, refresh interval, secret and when it counts as set up (D79). **A source with a secret and an address the user types must name that address in `secret.address`:** only then the secret is never sent anywhere else, in the app and on the server (D78); `null` is right only for a service with a fixed address, or when the address is stored inside the secret itself (Custom API, D108).

   Each of these files has one line in the table that puts them together: `src/shared/settings.ts` (fields and type), `src/shared/ipc.ts`, `src/shared/i18n/messages.ts` and [src/sources/registry.ts](../src/sources/registry.ts). A forgotten line is a compile error: in `source.ts` (settings), `host/ipc.ts` (channels) or `screenModeTitle` (texts).
   The tray, the switcher (its badges come from `BuiltInModeSchema` and the own cards) and the server take the rest from there.

2. Host: `host/api.ts` (injected `fetchFn`, errors with `kind` and `status`, no secrets in messages), `service.ts` (polling with backoff, publishes only changed
   cards: build it on `PollLoop` and `CardOutput` from `src/sourcekit/host/polling/`, let the error class extend `SourceApiError`, and set `internalErrors: "name"` when the address of a request holds a secret or personal data, D80; `src/sources/unraid/host/service.ts` is the shortest example), `host/ipc.ts` (it creates a `TemplateSourceIpc`, which brings stop, capture, the "painted" relay and the race-safe start flow, `handle` and `on` for its channels with the sender and argument checks, and `handleSecret` for the store from `openKeyStore`; it takes the `SourceEnvironment` as its second parameter and imports nothing from `electron`, D64), and add `register<Name>Ipc` to `REGISTER` in `src/main/contentSources.ts`; that creates its `TemplateHost` and registers the IPC.
3. Card: `card/{index.html,card.css,card.ts}`; the build finds the folder by its `card.ts`. Draw the layout for the 3.5" (320x480 / 480x320), call `fitToDisplay()` from `src/sourcekit/card/runtime.ts` in `card.ts` and use `var(--hair, 1px)` for 1 px lines; larger displays enlarge the layout, and in portrait the extra height arrives as `--extra` (D56). From 7" on the page has more layout pixels, and there are square, nearly square and very long displays: arrange them with container queries (D102). The host sends more list entries than the 3.5" shows, and the page hides what does not fit. Look at the card on every resolution of `src/shared/display/displayModels.ts` in both orientations, with long names, large numbers, no data and a message, before calling it done. Nothing on a display can be clicked. Also give it a view for round displays (D142): a `<section id="round" class="round">` beside `.card`, `/* include: round.css */` at the end of `card.css` (the geometry is in `src/sourcekit/roundShapes.ts`, the drawing in `src/sourcekit/card/roundDraw.ts`), drawn for 480x480 with text of at least 22 px inside a radius of 210; `clock/` is the shortest example. Look at it with a simulated 2.1" display.
4. Form (D112): one for both variants, in `form/`. `form.ts` has the fields, built with the parts of `src/sourcekit/form/`, and `check.ts` the rules, with tests. `options/` ties it to the app window; `src/sources/pihole/` is the shortest example, `rss/` one with a list and questions to the main process:
   - `options.html` with its place `<!-- options: <name> -->` in `src/renderer/index.html` (the build fails without it), `elements.ts` and an entry in the dropdown of `index.html`.
   - `bridge.ts`: its calls to the main process, built with `src/sourcekit/options/cardBridge.ts`. The preload script needs no change. A question of the form (`parts.ask`) needs no entry here.
   - `form.ts`: the `CardForm` of the source, with a row in `SOURCE_FORMS` (`src/renderer/sourceForms.ts`).
   - `options.ts`: its `cardFormActions` (how the card starts, its secret, its colours, what is picked in the form), with a row in `TEMPLATE_SOURCES` (`src/renderer/templateSources.ts`). A test fails when a source with a secret has no `refreshStatus`: without it the tray and the switcher would skip the source after every start.
     Options that need more room than the form get a dialog in a folder of its own, `editor/`, which imports neither `options/` nor `host/`, so that the server page uses the same one (Custom API, D108).
     Its style sheet is `editor/editor.css` (both builds find it by its place). While it is open the content must stay: call `holdContent` and `releaseContent` (`renderer/contentHold.ts`) in the app, and `ctx.api.setEditor(true)` every 20 s and `setEditor(false)` at the end on the server page; no test fails when that is missing.
     Leave the files that only build DOM out of the coverage (`vitest.config.mts`) and the mutation tests (`stryker.config.json`), and keep every rule out of them.
     A new look for a value of the Custom API: `model.ts`, `values.ts`, `body.ts`, `view.ts`, `editor/presentations.ts` and `texts.ts` fail to compile until they know it. Look yourself at `editor/displayControls.ts` (which limits it has) and at `isSmall` in `boardCard.ts` (whether it is a small box).
5. Tests for every new logic module (every file is covered at 100 % by default, see [testing.md](testing.md)). The card also gets an example in `server/integration/cards.ts` and its two reference pictures ([testing.md](testing.md), section 10; D81).
6. Use message cards with a `reason` code; tests assert the code, not the text.
7. **Rate limits and the switcher (D25):** the switcher leaves and re-enters the mode every few minutes, so a polling service must not start with a request each time. Keep the last good response over
   `stop()`/`start()` for the same input (see `WeatherService`, `SteamService`: a `Memo` with the `snapshot()` of the loop, `forget()` when the credentials change) or document why the source needs no such
   protection (Unraid: own server, 10 s polling; LibreHardwareMonitor: own PC, 2 s polling; RSS and Calendar keep the last answer of every address like Weather; Discord does not poll but keeps its gateway connection open for 10 minutes after `stop()`, because a new connection costs one of 1000 daily identifies, D34; Pi-hole polls every 30 s and reuses one login session, because Pi-hole limits sessions, D35; AdGuard Home: own server, 30 s polling, no sessions, D104; Uptime Kuma: own server that answers from its cache, 30 s polling, D106; Beszel: own server, 20 s polling, keeps only its token, because a hub limits logins, D127; the Custom API keeps the last answer, its graphs and a refused login in a `Memo`, D108; OpenRouter polls every 5 min and remembers its response, D39).
   (Media Player: local, no network; its worker stays for 10 minutes after `stop()`, because Windows does not say when a position was valid and a fresh worker would have to guess, D36).
   A source that may come up after the app (like LibreHardwareMonitor at login) shows a waiting card and retries without giving up instead of backing off into minutes (see `LhmService`).
8. Server (the Docker variant, D67): a row in `server/src/sources/sourceTable.ts` and, for a template-card source, an entry in `server/src/sources/sourceCatalog.ts` (the module and how the settings start it, with the functions of `start.ts`); the environment variable of its secret comes from the source table and is documented in `server/docker/.env.example`. A source that can work on a server shows the form of its `form/` folder there (D112). It needs a row in `server/web/ui/sourceForms.ts` (a missing one does not compile) and its place in `SOURCE_GROUPS` (`formModes.ts`); new texts need all four languages. A source that cannot work on a server is listed as unavailable with a reason, never left out.
9. Docs: how to set it up in [sources.md](sources.md), what it sends and stores in [privacy.md](privacy.md), its row in the table of [README.md](../README.md), the external service in [AGENTS.md](../AGENTS.md), an entry in [CHANGELOG.md](../CHANGELOG.md) and, for choices that do not follow from the code, in [decisions.md](decisions.md) (with its line in the contents).
10. Website: an invented card in `site/src/demo.ts` (it does not compile without one), a row in `site/src/sources.ts` and the number of sources in `site/index.html` ([site/README.md](../site/README.md)).

### Add an option or a button

1. Build it for both variants, the Windows app and the server (D99). Can one of them not have it for a technical reason, clear that up first.
2. Put the logic into `src/shared/`, `src/core/` or `src/sourcekit/`, with its tests.
3. Add the control to `src/renderer/index.html` and, with the same id, to `server/web/index.html`; wire it in `src/renderer/` and in `server/web/ui/`. `server/web/variants.test.ts` compares the two pages.
4. Texts in all four languages, docs, an entry in [CHANGELOG.md](../CHANGELOG.md), then `npm run check:all`.

### Add a card to the LibreHardwareMonitor screen

The screen shows up to four of the cards (CPU, GPU, RAM, Drives, Network) the user picks and orders in the "Cards" badge boxes (`LHM_MAX_CARDS`). The page of these cards is shared (D126): `src/sourcekit/meterView.ts` (texts, bars, graphs), `meterPlan.ts` (what has room), `card/meterCard.ts` (puts it on the page), `card/meterCard.css` and the panels in `card/meterPanels.html`. A new card needs:

1. an id in `LHM_CARD_IDS` and a badge label key in `LHM_CARD_TITLE_KEYS` (`src/sources/lhm/model.ts`); the badge boxes, the `lhmLayout` setting and the IPC schemas pick it up from there;
2. its values in `LhmStatusCardSchema`, built by `buildLhmStatus` only when the id is in the layout (a card that is not shown must not change the JSON), with tests against `src/sources/lhm/fixtures/lhm-data.json`;
3. its texts in `buildLhmStatusView` (`view.ts`);
4. a panel with `data-card="<id>"` in `src/sources/lhm/card/index.html` (inside `#stash`; in `meterPanels.html` when another source shows it too) and its entry under `meters` or `lists` in `card.ts`. A list gets the class `drives`, all others `meter`. Put what it can additionally
   show on a taller card into blocks with `from-m` / `from-l` / `from-xl`; the panel shares the height equally and is a size container, so nothing else is needed for the responsive layout.

### Add a display

Read D101 in [decisions.md](decisions.md) first (which displays are taken, and why). The two newest protocols are the patterns: BeadaPanel (USB, D134) and Trofeo Vision (HID, D136).

**A new model of a known protocol** is an entry in the table of its family (`usb/turingUsbModels.ts`, or `panelModels.ts`), with its tests, the README and the changelog.

**A new protocol** (all paths in `src/shared/display/` unless named):

1. Facts first: IDs, byte layout, order of the commands, from a document of the manufacturer or a free project. Copy no code; name the source in the README, `COPYRIGHT` and the decision. Look for commands that store something or restart the device, and never send them.
2. `panelModels.ts`: the protocol and how the device is recognised. A vendor ID that also stands on other devices never counts alone, and an identity that others share is `unsure`. Where a wrong greeting could restart a device, use `handshakeGate.ts`.
3. The packets in `usb/` (or beside the driver) as pure functions, the driver in `drivers/`, and its entry in `panelDrivers.ts`. The rest of the app asks for `capabilities`, never for the model. The size is known after `initSize()`.
4. The way to the device: serial, `usb/usbBulkLink.ts`, or HID (`usb/webHidLink.ts` in the app, `usb/usbHidLink.ts` in the server). A new one has to work in both variants.
5. App: the permission in `src/main/rendererAuth.ts`, the ports in `src/renderer/displayPorts.ts`, the opening in `src/renderer/serialSession.ts`.
6. Server: `server/src/display/` (`usbPanel.ts`, `displayLinks.ts`), the IDs in `server/docker/entrypoint.sh`, the udev rule in [docker.md](docker.md) and `server/docker/compose.override.example.yaml`.
7. Problem report: the protocol in `src/shared/diagnostics/displayFacts.ts` (its name) and `replyExcerpt.ts` (how much of an answer may be logged: never a serial number).
8. Tests against a strict panel in memory in `src/testContracts/` (it refuses wrong bytes), for both variants: connect, picture, all four orientations, loss and reconnect, silence, a wrong answer, close in the middle.
9. Docs: README (the table with its status, credits), `COPYRIGHT`, the credits in the info window of both pages, `site/index.html` and `site/src/check.ts`, `AGENTS.md` (permissions), [architecture.md](architecture.md), [rendering.md](rendering.md), [docker.md](docker.md), a decision, the changelog. Without a real device it is **experimental**, with the level of [D138](decisions.md#d138-the-readme-and-the-website-say-how-likely-a-display-is-to-work-2026-12-29), and the docs say what nobody has checked.

### Change display behavior

`pixelDiff.ts` (what is sent), `sendLoop.ts` (when), `drivers/` (bytes; the 3.5" is `lcdRevA.ts`). Run the tests
afterwards: `drivers.golden.test.ts` and `rgb565.golden.test.ts` compare the bytes with recorded fixtures.

### Package for Windows

`npm run dist` (installer + portable) or `npm run dist:portable`; output in `release/`. The build is unsigned. Electron fuses are applied during packaging.

## 4. Debugging

- Main process and renderer: start with `npx electron . --remote-debugging-port=9222`, then attach Chrome DevTools to `http://127.0.0.1:9222`.
  The VS Code launch configs "Debug Main (Electron)" and "Debug Renderer (Chrome DevTools)" are in the tracked [.vscode/launch.json](../.vscode/launch.json).
- Logs: console (all levels when unpackaged); file `%APPDATA%\Glimmer\logs\Glimmer.log` (notice/warn/error, rotates at 5 MB to `.1`).
  Throttled `diff:` telemetry is `debug` and never reaches the file.
- Dev-only hook `window.__turing` (connect, refreshPorts, getLcd, getScene, renderDiff, getConnected) for the CDP scripts; absent in packaged builds.
- Simulated displays (unpackaged builds only, D50): the Display dropdown lists simulated displays from 2.1" to 14.5" after the real ports. The 2.1" and 2.8" are round, and the preview shows them round; the 3.4" has the same 480x480 pixels with corners. Pick one and press Connect to see the app at that display size without hardware; every write is dropped. They never connect by themselves. The window grows to fit the preview (D52): the 5" in landscape is shown 1:1 in a wider window, the 7" at half size. Read the limits in D50 and D52.
- Display shows a shifted or broken image: unplug and replug USB (hardware reset); auto-reconnect picks it up again.

## 5. Known pitfalls

- **First connect needs a click.** Web Serial grants a port only through the chooser (user gesture). Afterwards the port is remembered and reconnects automatically.
- **A full frame takes ~2 s** (the panel is USB-native; the 115200 baud is nominal). Every write must stay its own USB transfer (drain mode, D26), otherwise the picture shifts at random; do not raise the baud rate either (D5 in [decisions.md](decisions.md)).
- **Single-instance lock:** a running (tray) instance makes `npm start` appear to do nothing.
- **Sandboxed preload:** do not import code with zod into `preload.ts`/`templatePreload.ts`/`setupFramePreload.ts`; type-only imports and files without imports such as `src/sources/names.ts` are fine.
- **Cards and the website render in offscreen windows** at the display size (D53, D54); the preview shows their captured frame on the canvas. They are not DOM elements and ignore CSS of the main page.
- **JSDoc rules apply to test files too.** Use `//` comments for test helpers; a `/** */` block without `@param`/`@returns` fails lint.
- **`--deny-warnings`:** a lint warning (for example `any`, a missing `import type`, an import cycle) fails the build in CI.
- **Prettier checks `docs/` and `README.md`.** Run `npm run format` after editing Markdown, or `format:check` fails in CI.
- **Settings** (`settings.json`, D118) are validated with per-field fallbacks; a new field needs a default and a `.default()`/`.catch()` so old saved settings stay valid.
- **Windows sleep/exclusive fullscreen games** can freeze the compositor; the app re-primes capture on `display:changed` and reconnects on resume.
- **Cookie encryption fuse is one-way:** switching it off later invalidates saved website logins.
- **Language:** write all text in English ([conventions.md](conventions.md) section 6).
