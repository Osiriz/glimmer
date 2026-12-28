# Conventions

Only conventions that are visible in the code, the configuration or were decided explicitly are listed. Each rule
names where it is enforced. Rules marked **Decision** were decided for the project (2026-12-05) and are applied throughout the code.
`D` and a number (D26) in a comment or a page is an entry in [decisions.md](decisions.md).

## 1. File and folder structure

```
src/
  main.ts, preload.ts, templatePreload.ts, setupFramePreload.ts   entry points (one bundle each)
  main/          main-process only (Electron APIs allowed): windows, tray, logging, the Windows-only Media Player
  core/          what the app and the Docker server share and needs Node: content sources, key store, security helpers (no Electron)
  renderer/      renderer only (DOM, Web Serial); controls/ = wiring of UI control groups
  shared/        pure logic used by several processes: no Electron, no DOM, no Node-only APIs
  templates/     one folder per card: index.html, card.css, card.ts
  setupFrame/    the frame page of the website's setup window: index.html, frame.css (no script, D55)
  testUtils.ts   helpers for tests only (not bundled)
.vscode/        shared VS Code launch, task and editor settings (tracked)
scripts/         build, asset copy, lint check, CDP scripts, benchmarks (excluded from oxlint and Prettier)
```

- Tests live next to the source: `foo.ts` and `foo.test.ts`.
- Keep Electron-free code Electron-free: `security.ts`, `keyStore.ts`, `trayMenu.ts`, `trayWindow.ts`, `startGuard.ts`
  describe only what they need through small structural interfaces (`SafeStorageLike`, `KeyFileSystem`, `TrayWindowLike`)
  or `import type`, so they run in plain Node tests.
- Browser/Electron-bound wiring stays thin; decisions are extracted into DOM-free modules (`sceneCore.ts`,
  `connectionMachine.ts`, `connectionView.ts`, `screenModeView.ts`, `format.ts`; those without renderer ties live in `src/shared/`: `connectionLogic.ts`,
  `initSequence.ts`, `galleryLogic.ts`).

## 2. Naming

- Files: camelCase (`keyStore.ts`, `sendLoop.ts`). Folders of the content sources: one lowercase word, the mode of the source (`steam`, `openrouter`, `pihole`).
- Suffix meaning: `xxxLogic.ts` = pure decisions, `xxxView.ts` = pure view model (state in, presentation fields out),
  `xxxFormat.ts` = text formatting, `xxxIpc.ts` = IPC handlers (`host/ipc.ts` in a content source), `*.d.ts` = ambient types.
- Types and classes PascalCase; constants UPPER_SNAKE (`BRIGHTNESS_MAX`, `POLL_INTERVAL_MS`); Zod schemas `XxxSchema`
  with the type derived as `export type Xxx = z.infer<typeof XxxSchema>`.
- IPC channels: `<area>:<action>` in camelCase (`website:setup`, `unraid:saveSecret`).
- Template pages make no connections: no web fonts, icon fonts or CDN libraries. Icons are inline SVG and fonts fall back to system fonts (Decision, see [decisions.md](decisions.md) D20).
- Underscore-prefixed identifiers are forbidden by oxlint (`no-underscore-dangle`), the only allowed one is `__turing`
  (dev-only diagnostics hook). Unused parameters must start with `_`.

## 3. Imports

- **Decision: relative imports without a file extension** (`"../shared/ipc"`). `moduleResolution: "Bundler"` and esbuild resolve them.
  All source files follow this since 2026-12-05 (`main.ts` and `preload.ts` used `.js` before).
- `import type { X }` for type-only imports (`verbatimModuleSyntax`; `typescript/consistent-type-imports` is a lint warning, and warnings fail `npm run lint`).
- Zod: `import * as z from "zod"`, not `import { z }`. With the named import esbuild cannot drop the translations of Zod (about 264 KB per bundle).
- `import/no-cycle` is a warning (fails lint): do not introduce cycles. The direction of imports is
  `main/` and `server/` -> `sources/<name>/host/` -> `sourcekit/host/` -> `core/` -> `shared/`, and `renderer/`, `card/` and `options/` -> `sourcekit/` -> `shared/`. No source imports from another one (`src/sources/imports.test.ts`). `core/` and `shared/` import no platform package
  (`electron`, `serialport`, `usb`, `playwright-core`, ...), `shared/` no Node module either. `no-restricted-imports` in `.oxlintrc.json` enforces it (D77).
- The sandboxed preloads may import only types from `shared/` (runtime imports would pull code, e.g. Zod, into the preload bundle).
  `bridges.ts` therefore uses type-only imports.
- Node built-ins: both `node:fs/promises` (newer files) and `fs/promises` (`main.ts`) appear; prefer the `node:` prefix in new code.

## 4. TypeScript and style

- Compiler flags (`tsconfig.json`, `tsconfig.renderer.json`): `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noImplicitOverride`, `noFallthroughCasesInSwitch`, `noUnusedLocals/Parameters`, `noImplicitReturns`, `isolatedModules`,
  `verbatimModuleSyntax`, `erasableSyntaxOnly`. Three configs: main (`tsconfig.json`), renderer + templates + shared
  (`tsconfig.renderer.json`, DOM libs), tests (`tsconfig.test.json`).
- `erasableSyntaxOnly`: no `enum`, no `namespace`, no constructor parameter properties. Use `as const` objects
  (see `Orientation`, `Cmd` in `lcdRevA.ts`) or Zod enums, and explicit class fields.
- Prettier ([.prettierrc](../.prettierrc)): 110 columns, double quotes, semicolons, trailing commas everywhere, LF. It also checks Markdown and JSON in this directory.
- `.editorconfig`: UTF-8, LF, 2 spaces. `.gitattributes` normalizes to LF.
- oxlint categories `correctness` and `suspicious` are errors; `perf` is a warning; `--deny-warnings` makes every warning fail.
  `no-await-in-loop` and `no-console` are off.

## 5. Documentation comments (JSDoc)

- Mandatory for every **exported** function, class and arrow-function constant (`scripts/check-jsdoc.mjs`, part of `npm run lint`).
  Non-exported helpers and class members are exempt but welcome when non-obvious.
- Quality rules from `.oxlintrc.json`: `@param` with name and description, `@returns` with description, `@throws` with description, no blank
  blocks, no unknown tags. **These also apply inside test files**: use `//` comments for test helpers instead of `/** */` blocks.
- Never repeat types in JSDoc (`@param {string}` is wrong); the signature carries the types.
- Write why/what, not the obvious. Comments are in English (Decision).

## 6. Language of user-facing text

**Decision (2026-12-05, changed 2026-12-16):** code, comments, JSDoc, log messages, README and docs are English. The app window is
available in English, German, French and Spanish (D59 to D61, [i18n.md](i18n.md)): its texts live in the catalogue `src/shared/i18n/locales/` and in the `texts.ts` of each content source, never in the
code or in `index.html`, and German, French and Spanish text exists only in `locales/de.ts`, `fr.ts` and `es.ts`. The cards on the display, the logs and the problem report stay
English. Numbers in the window follow the language (`en-US`, `de-DE`, `fr-FR`, `es-ES`).

## 7. Error handling

- Throw `Error` instances. For failures that callers must distinguish, use a typed error carrying a stable code:
  `OpenrouterApiError`/`SteamApiError`/`UnraidApiError`/`WeatherApiError`/`LhmApiError`/`RssApiError`/`CalendarApiError`/`DiscordApiError`/`PiholeApiError`/`AdguardhomeApiError`/`UptimekumaApiError`/`BeszelApiError`/`CustomapiError` (`kind`, `status`), `FatalSerialError` (name check via `classifySerialError`).
- **Error messages and logs never contain secrets, URLs, response bodies or personal names** (tokens, keys, friend names). API
  clients report only a `kind`, an HTTP status and a cause code (`networkCause`, `shapeCause` in `src/core/http.ts`: `ERR_CERT_AUTHORITY_INVALID`, `ECONNREFUSED`,
  `at players.*.steamid (invalid_type)`), never the message of the original error: it can quote the address or a header. `shapeCause` needs schemas without `z.record`. A user-supplied server URL (Unraid) is re-validated in main (`normalizeServerUrl`), only its origin is used, and requests to it
  refuse redirects and are bounded in time and size. The place picked in Weather is re-validated in main (channel schema), its coordinates are rounded to 2 decimals in the request, and neither they nor the search term appear in logs or errors (the place name is only the card label). The LibreHardwareMonitor host and port are re-validated in main (`normalizeLhmEndpoint`), the path is fixed and the login is never logged or sent to the renderer.
- Validate at boundaries and fail closed: IPC arguments, saved files, HTTP responses, results returned over IPC to the renderer.
  Settings use per-field fallbacks (`.catch(default)`) so one bad value does not discard the others.
- Handlers that return values (`ipcMain.handle`) throw; fire-and-forget handlers (`ipcMain.on`) drop invalid messages.
- Best-effort side effects (log writes, cache cleanup) must never throw into the caller (`RotatingLogFile.append` never rejects, `writeConsole` swallows EPIPE).
- Unhandled rejections are forwarded to the logger in both processes (`main.ts`, `renderer.ts`).
- Async races are guarded explicitly (`StartGuard`, `KeyStore.generation`, `run` identity checks in services). Check
  "am I still the current run?" after every `await` in long flows.

## 8. Logging

- `Logger` (`src/shared/diagnostics/logger.ts`) with levels `debug`, `info`, `notice`, `warn`, `error` and pluggable sinks. Main wires the
  console and the rotating file; the renderer forwards records through the `logger` bridge (`log:append`).
- Persisted: notice/warn/error, with file paths masked in the sink. Console: everything unpackaged, the same three when packaged.
- `notice` is only for the lines without which the log cannot be understood and that are no problem themselves: the start of the app with its
  version, the end of an outage that was logged, suspend and resume (D95). Everything else that is no problem stays `info`.
- Throttled telemetry stays `debug`.
- Log on state changes, not per tick, so an outage cannot flood the log. A source uses `OutageLog` (`src/sourcekit/host/polling/outageLog.ts`): the first
  failure, a change of its kind, and once that it answers again.

## 9. Dependency injection for testability

External effects are passed in, never imported inside logic: `fetchFn: FetchLike`, `fs`, `safeStorage`, the clock (`now`),
random source (`jitterDelayMs(base, random)`), `sleep`, `log`. Production wiring happens in `main.ts`/`contentSources.ts`/the `ipc.ts` of each source. New services follow
the same pattern so they are unit-testable without Electron or network. The source modules (`src/sources/<name>/host/ipc.ts`) take their platform as a
`SourceEnvironment` (IPC registrar, `fetchFn`, `openWebSocket`, `safeStorage`, data folder, optional `pickPath`) and import nothing from
`electron`, so the Docker variant registers the same modules (D64); the server's boundary test fails when one of them reaches `electron`.

## 10. Git

- **Commit messages:** Conventional Commits, as in the history: `feat(steam): ...`, `fix(security): ...`, `refactor(renderer): ...`,
  `build: ...`, `chore: ...`, `docs: ...`, `perf: ...`, `release: version X.Y.Z`. Lower-case subject, imperative, scope optional.
- Branches: `feature/<name>`, `fix/<name>`. Default branch: `main`.
- Dependabot opens updates weekly as `build(deps): ...` (`.github/dependabot.yml`): npm packages of the app and of `server/` (minor and patch updates in one pull request), the base image and the GitHub Actions. An update of `playwright-core` brings another Chromium: set `CHROME_TARGET` in `server/scripts/build.mjs` to its major version and take new reference pictures ([testing.md](testing.md), section 10).
- How a contribution gets in: [CONTRIBUTING.md](../CONTRIBUTING.md). Releases follow [releasing.md](releasing.md);
  the versions of both packages are bumped together and user-visible changes go into [CHANGELOG.md](../CHANGELOG.md).
- Never commit `dist/`, `coverage/`, `release*/`, `node_modules/` (all ignored).

## 11. Unwanted patterns (summary)

`any` (lint warning), `@ts-ignore`, disabled lint rules, enums/namespaces, `innerHTML`/`eval`, `nodeIntegration`, disabled
`sandbox`/`contextIsolation`, IPC without schema and sender check, renderer access to secrets, `process.env` configuration (none exists),
raw `console.log` in app code (use the logger), new runtime dependencies, wording assertions in tests.
