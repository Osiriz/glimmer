import { defineConfig } from "vitest/config";

/**
 * Vitest configuration of the integration tests (`npm run test:integration`): a real Chromium with the fonts of the
 * image, in a container (docker/Dockerfile, stage "integration"). They are no part of `npm test` or the coverage.
 */
export default defineConfig({
  // The container's file system belongs to root.
  cacheDir: "/tmp/vitest",
  test: {
    fsModuleCache: false,
    environment: "node",
    include: ["integration/**/*.integration.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
