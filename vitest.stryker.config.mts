import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config.mts";

/**
 * Vitest configuration for the mutation run (`npm run test:mutation`, see docs/testing.md, section 9).
 * It is the normal configuration with a longer test timeout: the instrumented code is much slower
 * (every mutated expression checks which mutant is active), so a hot-loop test such as the seeded PixelDiff
 * one needs far more than Vitest's 5 s although it takes about half a second normally.
 */
export default mergeConfig(
  base,
  defineConfig({
    test: {
      testTimeout: 60_000,
    },
  }),
);
