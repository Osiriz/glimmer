import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "web/**/*.test.ts"],
    // Longer than the wait of testUtils.ts, so a failed wait names its assertion instead of the time limit.
    testTimeout: 20_000,
    coverage: {
      provider: "v8",
      // The same policy as the Electron app (docs/testing.md, "Coverage policy"): every file of the
      // server counts and must reach 100 %, unless it is listed below with a reason. The Electron
      // coverage keeps counting only ../src.
      include: ["src/**/*.ts", "web/**/*.ts"],
      exclude: [
        "src/**/*.test.ts",
        "web/**/*.test.ts",
        "src/testUtils.ts",
        // Process entries: they only wire process.env, process.stdout, the signals and process.exit to
        // main.ts and the health probe, which are tested. Running them would start a real process.
        "src/server.ts",
        "src/healthcheck.ts",
        // Glue to Playwright that needs a real Chromium; its logic is in chromiumCardHost.ts (tested), and the
        // integration tests and the image's smoke test run it.
        "src/render/chromiumBrowser.ts",
        // The DOM layer of the configuration page: it only puts the tested parts (check.ts of the sources, api.ts,
        // view.ts) on the screen and wires events. The integration tests drive it in a real browser (integration/page.integration.ts).
        "web/ui/**",
        "web/sources/*/form.ts",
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
