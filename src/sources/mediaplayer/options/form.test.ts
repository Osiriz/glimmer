import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as MediaplayerForm from "./form";

/**
 * The module with fresh state (it remembers the option).
 * @returns the module's exports
 */
async function load(): Promise<typeof MediaplayerForm> {
  vi.resetModules();
  return import("./form");
}

describe("the Media Player form", () => {
  let form: typeof MediaplayerForm;

  beforeEach(async () => {
    form = await load();
  });

  it("starts without the priority and without media playing", async () => {
    expect(form.readMediaplayerSettings()).toEqual({ mediaplayerPriority: false });
    expect((await import("./state")).mediaplayerState.playing).toBe(false);
  });

  it.each([true, false])("saves the priority it was shown: %s", (mediaplayerPriority) => {
    form.showMediaplayerSettings({ mediaplayerPriority });
    expect(form.readMediaplayerSettings()).toEqual({ mediaplayerPriority });
  });
});
