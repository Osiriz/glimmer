import { defineConfig } from "vitest/config";

/**
 * Vitest configuration of the integration tests (`npm run test:integration`): a real Chromium with the fonts of the
 * image, in a container (docker/Dockerfile, stage "integration"). They are no part of `npm test` or its coverage.
 */
export default defineConfig({
  // The container's file system belongs to root.
  cacheDir: "/tmp/vitest",
  test: {
    fsModuleCache: false,
    environment: "node",
    globalSetup: ["integration/coverageReport.ts"],
    include: ["integration/**/*.integration.ts"],
    // Each file has a server and two Chromiums: about 250 processes and 600 MB, of the 2 GB of the container.
    maxWorkers: 2,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // coverageReport.ts evaluates the coverage after the last test.
    teardownTimeout: 60_000,
  },
});
