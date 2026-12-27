import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      // Every source file counts and must reach 100 %, unless it is listed under `exclude`
      // below with a reason. A new file is therefore covered by default: either test it, or
      // (for code that needs a real DOM and cannot be tested without one) add it to the
      // exclusion list on purpose. See docs/testing.md, "Coverage policy".
      include: ["src/**/*.ts"],
      exclude: [
        "src/**/*.test.ts",
        "src/**/*.d.ts",
        "src/testUtils.ts",
        "src/testContracts/**",
        // Template page scripts: DOM rendering of a card in its own view.
        "src/sourcekit/card/**",
        "src/sources/*/card/**",
        // The kit of the forms and the forms built with it: creating elements and wiring them. What may be saved is
        // decided in the `check.ts` files (covered). Checked by the page tests of the server and by hand.
        "src/sourcekit/form/{dom,info,controls,formParts,formFrame}.ts",
        "src/sources/*/form/form.ts",
        // The renderer files that are built on real DOM traversal (closest, dataset, classList,
        // drag events, focus) and the thin wiring of the two badge lists around it. Their list logic is
        // in shared/content/badgeList.ts (covered); a test would need a DOM implementation, which the project
        // does not use (no jsdom). Checked by hand.
        "src/renderer/controls/badgeList.ts",
        "src/renderer/controls/switcherSettings.ts",
        "src/sources/lhm/options/cards.ts",
        // The worker thread of the Media player source: it only connects the native Windows media
        // session library to wire.ts (covered), and a native module cannot run in the tests.
        "src/sources/mediaplayer/hostWindows/worker.ts",
        // The feed list of the RSS form: element creation and event delegation. The text of a row
        // is `feedLabel` (rss/model.ts, covered); the decisions are in options.ts (covered).
        "src/sources/rss/options/feedList.ts",
        // The list of calendars in the calendar form, likewise; the decisions are in options.ts (covered).
        "src/sources/calendar/options/calendarList.ts",
        // The editor of the Custom API: building the dialog, its lists and its focus. What a click does, what is
        // listed and what the cards would show is decided in the other files of editor/ (covered). The picture of the
        // display in it is a canvas copy. Checked by the page tests of the server and by hand.
        "src/sources/customapi/editor/{dom,displayControls,cardPane,cardTabs,connectionFields,listPane,sampleList,valueRow,editorFooter,dialog}.ts",
        "src/sources/customapi/options/picture.ts",
        // The server and channel dropdowns of the Discord form: option elements only. Which entries
        // and which choice are decided in options.ts (covered).
        "src/sources/discord/options/selects.ts",
        // The info buttons: toggling a panel and handing a link to the main process, all DOM.
        "src/renderer/controls/infoHints.ts",
        // The transfer chart: building bar elements and placing a tooltip from element rectangles. What a bar,
        // a count and a text say is decided in shared/display/transferHistory.ts (covered); what is recorded, in sceneCore.ts (covered).
        "src/renderer/controls/transferChart.ts",
        "src/renderer/controls/transferChartView.ts",
        // Language: filling the page from the catalogue (DOM traversal, building elements), the first import that
        // sets the language of the page, and the dropdown of the settings. The decisions are in shared/i18n/
        // (bindings, rich text, language choice: covered) and main/language.ts (covered).
        "src/renderer/i18n.ts",
        "src/renderer/language.ts",
        "src/renderer/controls/languageSelect.ts",
      ],
      thresholds: {
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100,
      },
    },
  },
});
