import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config.mts";

/**
 * Vitest configuration for the mutation run of the server (`npm run test:mutation:server` in the parent
 * directory, see docs/testing.md, section 9). It is the normal configuration of the server with a longer test
 * timeout, for the same reason as the one of the app: the instrumented code is much slower.
 */
export default mergeConfig(
  base,
  defineConfig({
    test: {
      testTimeout: 60_000,
    },
  }),
);
