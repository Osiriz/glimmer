# Testing

`npm run test:coverage` must meet the 100 % thresholds (statements, branches, functions, lines) for every file in the coverage list.

## 1. Test types

| Type                     | Exists | How                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit                     | yes    | Vitest, `environment: "node"`, files `src/**/*.test.ts` next to the source                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Integration (in-process) | partly | Services tested with fake network, fake timers and fake key store (`steam/service.test.ts`, `unraid/service.test.ts`, `weather/service.test.ts`, `lhm/service.test.ts`, `rss/service.test.ts`, `pihole/service.test.ts` with a fake API (session reuse, re-login, backoff), `mediaplayer/service.test.ts` with a fake worker (linger, restart backoff, resume), `mediaplayer/sessionBook.test.ts` for the folding of the worker's messages, `discord/service.test.ts` with a fake gateway socket; `discord/gateway.test.ts` drives the gateway protocol with a fake socket and fake timers) |
| Component / DOM          | partly | No jsdom. Renderer controls are tested against minimal `EventTarget` fakes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Electron / main wiring   | yes    | `main.ts`, the window/tray/IPC modules in `src/main/` and the preloads run against a mocked `electron` module; the platform-neutral `host/ipc.ts` get a fake `SourceEnvironment` instead (D64): they check wiring, authorization and delegation, not real Electron                                                                                                                                                                                                                                                                                                                          |
| E2E                      | manual | CDP scripts `scripts/cdp-*.mjs` against a running dev build and, for most of them, a real display                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Parity                   | yes    | `rgb565.golden.test.ts`: TS RGB565 conversion vs a fixture produced by Python `library/lcd/serialize.py`, byte for byte                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Server package           | yes    | `server/` has its own Vitest run (`npm test` there), the same 100 % policy over `server/src` and the tested part of `server/web` (forms, checks, API client, view logic); the HTTP server is tested over real sockets (`httpServer.test.ts`, `mainApi.test.ts` run the whole server with a simulated panel and a fake browser)                                                                                                                                                                                                                                                              |
| Contracts                | yes    | `src/testContracts/`: the same cases for the adapters of the app and of the server; in `npm test` against fakes and Node, with `npm run test:electron` in a real Electron (D81)                                                                                                                                                                                                                                                                                                                                                                                                             |
| Pictures and page        | yes    | `server/integration/`: every card against a reference picture and the configuration page in a real Chromium, in a container (section 10, D81)                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Image                    | yes    | `npm run test:smoke` in `server/`: the image with the options of `compose.yaml` and a simulated display                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Mutation testing         | manual | StrykerJS with the Vitest runner, `npm run test:mutation`, not in CI (section 9, D48)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

Rationale for the scope: decisions live in DOM-free modules and are tested thoroughly. The wiring around them (Electron
main process, renderer entry point, serial session, render loop) is tested against fakes: a mocked `electron` module, an
in-memory `SerialPort` on real streams, fake timers. These tests prove the wiring, ordering and error handling, but not that
real Electron or a real panel behaves the same, which stays with the manual E2E scripts.

## 2. Commands

```
npm test                  # vitest run
npm run test:watch        # vitest (watch)
npm run test:coverage     # vitest run --coverage, thresholds enforced
npx vitest run src/shared/display/pixelDiff.test.ts   # one file
npx vitest run -t "name part"                  # by test name
npm run test:electron     # the contracts in a real Electron, a few seconds
```

**"Full test run":** a request for a full test run (usually after a finished feature) means the checks of AGENTS.md ("Before you call a change done") over the whole project, every test and not only the ones of the changed files: `typecheck`, `lint`, `format:check` and `test:coverage`. It never includes mutation testing; that is section 9 and the release checklist, and is run only on request by name or at a release.

## 3. Coverage policy

- Provider v8, thresholds 100 % for statements, branches, functions and lines. **Every file under `src/` counts** (`include: src/**/*.ts`)
  except the ones in the `exclude` list of [vitest.config.mts](../vitest.config.mts), which is grouped and commented by reason
  (template page scripts, the worker thread `mediaplayer/hostWindows/worker.ts` that only connects the native library to the tested `wire.ts`, and the DOM-only renderer files such as `controls/switcherSettings.ts`, `rss/options/feedList.ts` and `discord/options/selects.ts`).
  Excluded from the thresholds does not mean untested: the shared page runtime `sourcekit/card/runtime.ts` (render reports, ticking
  cards) has its own tests with `window` and `requestAnimationFrame` stubbed.
- **A new file is covered by default and must reach 100 %.** If it needs a real DOM and cannot be tested meaningfully,
  first extract the decision logic into a DOM-free module and cover that; only the thin DOM code that is left may be added to the
  `exclude` list, deliberately and with its group's reason.
- `src/testUtils.ts` and `*.d.ts` are excluded (helpers and declarations).
- **Server package:** `server/vitest.config.mts` counts every file of `server/src` and `server/web`. Excluded, with reasons in the file: the process entries `server.ts` and `healthcheck.ts`, the Chromium glue `render/chromiumBrowser.ts`, and `web/ui/**` with `web/sources/*/form.ts` (the DOM layer of the configuration page, which only puts the tested `check.ts` files, `api.ts` and `view.ts` on the screen). The page is driven in a real browser by the integration tests (section 10).
- `vitest.config.mts` is the authority for what is covered.
- `renderer/connection.ts` is covered by `connection.test.ts` with the serial session and the other renderer modules mocked;
  `serialSession.ts` by `serialSession.test.ts` with a fake `SerialPort` on real streams. `renderer.ts` and `elements.ts` are
  covered too (`elements.test.ts` also checks that every requested id exists in `index.html`).

## 4. What to test

For every new or changed behavior cover, as far as applicable:

1. **Happy path** — the normal result.
2. **Edge cases** — boundaries (0, max, off-by-one, empty list, `null`/`undefined` where the type allows), thresholds, rounding.
3. **Error paths** — every failure class the code distinguishes (`auth`, `rate`, `network`, `server`, `shape`, aborted, timeout).
4. **Problematic input** — wrong types, oversized strings, malformed URLs, `file:`/`javascript:` schemes, UNC paths, path traversal and
   symlink escapes, secrets in error text, unknown enum values, invalid JSON.
5. **Time and concurrency** — races (stop during start, save during load), backoff sequences, resume after sleep; use fake timers.
6. **Security properties** — secrets never in messages or logs; unauthorized senders rejected; permissions denied.

## 5. Forbidden and fragile patterns

- **Do not assert UI wording.** No `toBe("Connect")`, `toContain("Token invalid")`, `toThrow("...message text...")` on user-visible
  copy, no assertions on formatted label strings. Copy changes over time;
  such tests break for the wrong reason.
  Instead assert:
  - a **stable code**: `kind`, `reason` (message cards), `badgeState`, `level`, `type`, `OpenrouterApiError.kind`, `UnraidApiError.kind`, `WeatherApiError.kind`, `LhmApiError.kind`, `RssApiError.kind`, `FeedParseError.kind`, `DiscordApiError.kind`, `PiholeApiError.kind`, the Discord list `reason`, the Unraid `health` code;
  - the **data a text carries**: `digitGroups(text)` returns the digit runs (`"2 Std. 18 Min."` gives `["2", "18"]`);
  - **dynamic input echoed back**: `toContain(portDesc)`, the id of a missing element;
  - **structure**: non-empty, distinct from another state, `toThrow()` without text;
  - that **failure classes stay distinguishable**: collect messages with `thrownMessage(fn)` and compare with `new Set(messages).size`.
    Helpers: [src/testUtils.ts](../src/testUtils.ts) (`digitGroups`, `thrownMessage`).
- Exception: developer-facing messages from non-UI protocol code (`lcdRevA.ts`, `pixelDiff.ts`: `/Invalid image rectangle/`)
  may be matched by a stable fragment. Do not extend this to anything a user can see.
- No real network, no real timers for waiting (use `vi.useFakeTimers()`; only the server tests on real sockets wait, with `eventually()` from `server/src/testUtils.ts`), no sleeping, no random data without a seed, no test order dependencies.
- No snapshot tests of text or markup. No assertions on private implementation details when a public result exists.
- Never put real tokens, keys, SteamIDs, server addresses or hostnames into tests. Existing fixtures use obviously fake values (`76561198000000001`, `sk-ant-...` patterns, placeholder Unraid keys and addresses, coordinates of public landmarks for Weather, never the user's own location).
- Do not weaken a test to make it pass; fix the code or the expectation with a reason.

## 6. Mocking and test data

- **Inject, do not patch:** services take `fetchFn`, `loadKey`/`loadToken`, `onCard`, `log`, `now`; `KeyStore` takes `safeStorage` and `fs`
  stand-ins. Tests build a `setup()` function returning the object under test plus the controllable world (fake responses, gates for
  holding a request in flight, recorded calls). See `steam/service.test.ts`, `keyStore.test.ts`.
- **Renderer modules:** `vi.hoisted` for fake control classes, `vi.mock("../elements", ...)` for DOM-bound dependencies, then import the
  module under test (see `controls/display.test.ts`). `vi.clearAllMocks()` in `beforeEach`; reset the shared `state` object explicitly.
- **Time:** `vi.useFakeTimers()` and `vi.advanceTimersByTimeAsync(...)`; `settle()` helpers flush microtasks.
- **Test data:** small inline builders (`json(status, body)`, `card()`, `game()`), a GraphQL `data` fixture in `unraid/model.test.ts` and an Open-Meteo forecast fixture (`rawBody()`) and a geocoding result fixture (`rawResult()`) in `weather/model.test.ts`, and a trimmed, anonymized LibreHardwareMonitor `data.json` (`src/sources/lhm/fixtures/lhm-data.json`: generic host name, no network adapters) for `lhm/model.test.ts`; `rss/feed.test.ts` builds its RSS 2.0, Atom and RDF documents inline. The Discord tests build gateway payloads (`guild()`, `presence()`, `message()`) inline with made-up snowflakes; never a real bot token or server ID.
  Apart from these and the reference pictures of section 10 there are no fixture files.
- Electron types are used with `import type` only; never import `electron` at runtime in a test.

## 7. Manual end-to-end tests (CDP)

Not part of CI. They drive the real renderer through the dev-only `window.__turing` hook (exposed only when the app is not packaged).

1. Quit running instances (single-instance lock), then start `electron . --remote-debugging-port=9222` after `npm run build`.
2. Get the renderer's `webSocketDebuggerUrl` from `http://127.0.0.1:9222/json`.
3. Run one script with that URL as argument:

| Script                        | Purpose                                                   |
| ----------------------------- | --------------------------------------------------------- |
| `scripts/cdp-serial-test.mjs` | Query `navigator.serial` state and try to open/write      |
| `scripts/cdp-hwtest.mjs`      | Guided hardware test, a person compares panel and preview |

`cdp-hwtest.mjs` finds the renderer on port 9222 by itself (the URL argument is optional) and needs the display connected,
the Content Source Switcher off (the script switches to the hidden test pattern itself through `window.__turing.showTestPattern()`). Each step sends the reference pattern
(`src/shared/display/hwTestPatterns.ts`), then its updates: full frames, tile and band rectangles, a stress sequence and a timing step
whose paint time the person measures; the preview shows the expected end state, the person answers y/n and the script prints a
summary table. `--with-optional` adds two diagnostic steps: `undrained` (the negative control of D26, writes not drained, expected to
fail now and then) and `unaligned` (no 8 px alignment). `--ref-gap <ms>` adds a pause after the reference frame (isolates the
full-frame to update transition), `--repeat <n>` runs every step n times, `--steps id1,id2` picks steps. Afterwards the app resumes
with a full frame.

Other scripts: `scripts/bench-rgb565.js` (A/B benchmark), `scripts/proto-pixeldiff.js` (prototype of the diff abstraction). The
scripts are excluded from oxlint and Prettier ("must stay runnable as-is").

## 8. CI

[.github/workflows/glimmer.yml](../.github/workflows/glimmer.yml): `npm ci`, `typecheck`, `lint`, `format:check`,
`test:coverage`, `build`, `npm audit --omit=dev --audit-level=moderate` (the RGB565 parity test runs with the unit tests; no Python). Windows, Node 22, 24 and 26.
Triggered by every change outside `server/`. After the build `npm run test:electron` runs as well, and with Node 24 the app is packaged once without an installer.

[.github/workflows/glimmer-server.yml](../.github/workflows/glimmer-server.yml): the same checks for `server/`, the app's unit tests on Linux, the image on amd64 and arm64 with its smoke test, and the integration tests on amd64.

[.github/workflows/release.yml](../.github/workflows/release.yml): only for a tag `vX.Y.Z`; the checks, the Windows packages and a draft release ([releasing.md](releasing.md)).

## 9. Mutation testing

Coverage says which lines the tests run; mutation testing says whether they would notice a change. [StrykerJS](https://stryker-mutator.io) changes the code in small ways (a `<` becomes `<=`, a `+` a `-`, a condition `true`) and runs the tests for each change: a failing test **kills** the mutant, a mutant that no test notices **survives**.

```
npm run test:mutation                          # whole project, writes reports/mutation.html
npm run test:release                              # test:coverage (100 % thresholds), then test:mutation
npx stryker run --mutate src/shared/display/bgra.ts    # one file (the fast way while working on a test)
npm run test:mutation:server                   # the Docker variant (server/), writes reports/mutation-server.html; `npm run test:mutation` in server/ starts the same run
npx stryker run stryker.server.config.json --mutate server/web/formCheck.ts   # one file of the server
```

- Configuration: [stryker.config.json](../stryker.config.json) (reasons in D48). It uses the Vitest runner with [vitest.stryker.config.mts](../vitest.stryker.config.mts) (the normal configuration plus a 60 s test timeout: the instrumented code is much slower, and the seeded PixelDiff test ran into Vitest's 5 s limit in the first test run), `coverageAnalysis: "all"` (every mutant runs against all tests and stops at the first failure; `perTest` never saw the tests of a file for code that runs when the file is loaded, such as schemas and constants) and incremental mode (`reports/stryker-incremental.json`; delete it to force a full run).

- **The server has its own run** (D75): [stryker.server.config.json](../stryker.server.config.json) mutates `server/src/**` and `server/web/**` and runs the tests of `server/` (through [server/vitest.stryker.config.mts](../server/vitest.stryker.config.mts), the server's normal configuration plus the 60 s timeout). It is started from this directory, not from `server/`, because the server imports `../src` and the sandbox copy has to contain both. Its own incremental file is `reports/stryker-server-incremental.json`, its report `reports/mutation-server.html`. The `mutate` list repeats the coverage `exclude` list of [server/vitest.config.mts](../server/vitest.config.mts) (process entries, `chromiumBrowser.ts`, `web/ui/**`, `web/sources/*/form.ts`); the Electron run does not touch `server/`, and the server run mutates nothing under `src/`.

- **After adding tests, run with `--force`** (`npm run test:mutation:server -- --force`, or `npx stryker run stryker.server.config.json --force`). The incremental file does not run a surviving _static_ mutant again when only tests were added: a static mutant is one in code that runs when the module is loaded (constants, regular expressions, tables), Stryker cannot tie it to a single test, and keeps its old result (found on 2026-12-21: 145 survivors with `testsCompleted` equal to the old suite size). Without `--force` the score shows the state before the new tests for those mutants.

### When to run it

- **Not for every feature, and not what "full test run" means** (see section 2). The daily loop is `npm test` and `npm run test:coverage`; neither runs Stryker, so they stay as fast as before. A new feature or a fix needs its normal tests and the 100 % coverage, not a mutation run. Do not add it to the "Before you call a change done" commands of AGENTS.md.
- **Run time, measured on 2026-12-12:** one file takes 2 to 3 minutes (`npx stryker run --mutate src/sources/lhm/model.ts`). A surviving mutant runs the whole suite (about 85 s), a killed one only up to its first failing test, so the run time depends on the survivors: with about 2,400 of them the first full run was stopped after 47 minutes; after the survivors were reduced (score 96.65 %, 479 survivors) three group runs over the whole project took 6 to 25 minutes each. Later runs are shorter through the incremental file. The first full run of the server (`npm run test:mutation:server`, 2026-12-21) took 27 min 38 s and scored 85.81 % (760 survivors). After tests were written for the survivors (D75), the run with `--force` took 21 min 21 s and scored 96.98 % (151 survivors). The second pass (31 min) gave 97.00 % (150); the survivors left were read by hand and are equivalent (D75).
- **At every release, before the package is built.** [releasing.md](releasing.md) runs `npm run test:release` (the coverage run, then the mutation run of the app, then the one of the server) before `npm run dist`. A full run takes a long time (the first one is the slowest; the incremental file makes later runs much shorter), so it is a release step, not a step of the daily work.
- **On the file you just changed, when you want to.** `npx stryker run --mutate src/shared/foo.ts` takes seconds to a few minutes and shows where the tests of that file are weak. Worth doing for a new or changed module with real logic (parsers, validation, decisions), not for wiring.
- **Not in CI, but a release needs 95 %** (`thresholds.break` in both configurations, D81): below it `npm run test:mutation` and `npm run test:release` fail. The limit counts for a run on a single file as well, because the incremental file brings the rest of the project along. The score also colours the report: 90 % and more green, below 75 % red.

### How to work with the result

- **Aim for the weak spots, not for 100 %.** Some mutants are equivalent and can never be killed. Look at the files with the lowest score and at the survivors in logic modules; leave wiring and glue code alone unless a survivor points at a real gap.
- **A few targeted tests, not hundreds.** One test with a boundary value usually kills a whole group of survivors. A test written for a survivor is an ordinary `*.test.ts` and runs in `npm test` and `npm run test:coverage` like every other test; it does not make them slower in any way that matters.
- **Do not weaken the daily loop for it.** Tests must stay quick and free of real waiting (section 5); a test that is only slow because of the mutation run is not a reason to change it.
- A survivor is a question, not an error. Either a test is missing (add one with a boundary or a value that tells the original from the mutant), or the mutant is **equivalent** (it changes nothing observable, for example `i < length` against `i <= length` when reading past the end of a typed array gives `undefined` and is ignored). Do not write a test only to kill an equivalent mutant; leave it.
- The mutated files are the ones the coverage policy counts. A file that is added to the coverage `exclude` list of `vitest.config.mts` has to be excluded in `mutate` of `stryker.config.json` as well; the same holds for `server/vitest.config.mts` and `stryker.server.config.json`.
- The same rules as for every test apply to a test written because of a survivor (no UI wording, see section 5).

## 10. Integration tests in the image

They need Docker (Linux containers) and run in `server/`; the commands are the same in PowerShell, WSL and Linux:

```
npm run test:integration                 # build the test image, compare the pictures, drive the page
npm run test:integration -- --update     # take new reference pictures
npm run test:integration -- --no-build   # use the test image as it is
npm run test:smoke                       # start the normal image (docker build -f docker/Dockerfile -t glimmer:local ..)
```

- **A picture differs:** the new one is in `server/integration/output/`, the expected one in `server/integration/references/`. When the change is wanted, take new references, **look at every changed picture** and commit them with the change.
- **A new card** needs an example in `server/integration/cards.ts` with every part of the page filled, and its two reference pictures.
- **A new Chromium or font package** may change many pictures a little: take new references in a commit of their own.
- The tests use made-up data, make no request outside the container and are not part of `npm test`, the coverage or the mutation run.
