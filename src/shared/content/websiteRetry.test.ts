import { describe, expect, it } from "vitest";
import { WEBSITE_RETRY_BASE_MS, WEBSITE_RETRY_MAX_MS, websiteRetryDelayMs } from "./websiteRetry";

describe("websiteRetryDelayMs", () => {
  it("doubles with every failure up to the limit", () => {
    expect([1, 2, 3, 4, 5, 6, 60].map(websiteRetryDelayMs)).toEqual([
      WEBSITE_RETRY_BASE_MS,
      30_000,
      60_000,
      120_000,
      240_000,
      WEBSITE_RETRY_MAX_MS,
      WEBSITE_RETRY_MAX_MS,
    ]);
  });
});
