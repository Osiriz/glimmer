import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, bridge } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control that can fire events. */
  class FakeControl extends EventTarget {
    textContent = "";
    disabled = false;
  }
  return {
    controls: {
      mediaplayerForm: new FakeControl(),
      mediaplayerLoadBtn: new FakeControl(),
      mediaplayerStatus: new FakeControl(),
    },
    bridge: { start: vi.fn() },
  };
});

vi.mock("./elements", () => controls);
vi.mock("./bridge", () => ({ mediaplayer: bridge }));
vi.mock("../../../sourcekit/options/templateCard", () => ({
  startTemplateCard: vi.fn(() => Promise.resolve()),
  wireCardSignals: vi.fn(),
}));

import { autoLoadMediaplayer, loadMediaplayer, wireMediaplayerControls } from "./options";
import { startTemplateCard, wireCardSignals } from "../../../sourcekit/options/templateCard";

/**
 * The spec the last card start was given.
 * @returns the spec passed to startTemplateCard
 */
function lastSpec() {
  return vi.mocked(startTemplateCard).mock.calls.at(-1)![0];
}

beforeEach(() => {
  vi.clearAllMocks();
  controls.mediaplayerStatus.textContent = "";
});

describe("loadMediaplayer", () => {
  it("starts the card of the mediaplayer mode through the bridge", async () => {
    await loadMediaplayer();
    const spec = lastSpec();
    expect(spec.mode).toBe("mediaplayer");
    expect(spec.bridge).toBe(bridge);
    expect(spec.loadButton).toBe(controls.mediaplayerLoadBtn);
    await spec.start();
    expect(bridge.start).toHaveBeenCalledTimes(1);
  });

  it("shows the status below the form", async () => {
    await loadMediaplayer();
    lastSpec().setStatus("text");
    expect(controls.mediaplayerStatus.textContent).toBe("text");
  });
});

describe("autoLoadMediaplayer", () => {
  it("starts the card without asking for anything", async () => {
    await autoLoadMediaplayer();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });
});

describe("wireMediaplayerControls", () => {
  it("reloads on submit without leaving the page, and connects the card signals", async () => {
    wireMediaplayerControls();
    const event = new Event("submit", { cancelable: true });
    controls.mediaplayerForm.dispatchEvent(event);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(event.defaultPrevented).toBe(true);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    expect(wireCardSignals).toHaveBeenCalledWith("mediaplayer", bridge);
  });
});
