import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, bridge, form, app } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control that can fire events. */
  class FakeControl extends EventTarget {
    textContent = "";
    disabled = false;
    value = "";
  }
  return {
    controls: {
      clockAppColorsCheckbox: new FakeControl(),
      clockForm: new FakeControl(),
      clockLoadBtn: new FakeControl(),
      clockMinimalCheckbox: new FakeControl(),
      clockPrimaryRange: new FakeControl(),
      clockSecondaryRange: new FakeControl(),
      clockStatus: new FakeControl(),
    },
    bridge: { start: vi.fn(), setStyle: vi.fn() },
    form: {
      readClockStyle: vi.fn(() => ({ primary: 12, secondary: 141 })),
      readClockMinimal: vi.fn(() => false),
      readClockFollowsApp: vi.fn(() => false),
      syncClockColors: vi.fn(),
      updateClockSwatches: vi.fn(),
    },
    // The colours of the app: what the window shows, and who asked to hear about changes.
    app: {
      style: { primary: 150, secondary: 60 },
      listeners: [] as Array<(style: { primary: number; secondary: number }, cycleStep: boolean) => void>,
    },
  };
});

vi.mock("./elements", () => controls);
vi.mock("./bridge", () => ({ clock: bridge }));
vi.mock("./form", () => form);
vi.mock("../../../renderer/appThemeForm", () => ({
  readAppStyle: vi.fn(() => app.style),
  onAppStyleChange: vi.fn(
    (listener: (style: { primary: number; secondary: number }, cycleStep: boolean) => void) => {
      app.listeners.push(listener);
    },
  ),
}));
vi.mock("../../../renderer/settings", () => ({ saveSettings: vi.fn() }));
vi.mock("../../../sourcekit/options/templateCard", () => ({
  startTemplateCard: vi.fn(() => Promise.resolve()),
  wireCardSignals: vi.fn(),
}));

import { autoLoadClock, loadClock, wireClockControls } from "./options";
import { saveSettings } from "../../../renderer/settings";
import { startTemplateCard, wireCardSignals } from "../../../sourcekit/options/templateCard";

/**
 * The spec the last card start was given.
 * @returns the spec passed to startTemplateCard
 */
function lastSpec() {
  return vi.mocked(startTemplateCard).mock.calls.at(-1)![0];
}

// Wire the controls once; the listeners stay for every test.
wireClockControls();
const signalWiring = [...vi.mocked(wireCardSignals).mock.calls];

beforeEach(() => {
  vi.clearAllMocks();
  controls.clockStatus.textContent = "";
  form.readClockStyle.mockReturnValue({ primary: 12, secondary: 141 });
  form.readClockMinimal.mockReturnValue(false);
});

describe("loadClock", () => {
  it("starts the card of the clock mode through the bridge, with the colours and variant of the form", async () => {
    form.readClockStyle.mockReturnValue({ primary: 3, secondary: 200 });
    form.readClockMinimal.mockReturnValue(true);
    await loadClock();
    const spec = lastSpec();
    expect(spec.mode).toBe("clock");
    expect(spec.bridge).toBe(bridge);
    expect(spec.loadButton).toBe(controls.clockLoadBtn);
    await spec.start();
    expect(bridge.start).toHaveBeenCalledWith(3, 200, true);
  });

  it("shows the status below the form", async () => {
    await loadClock();
    lastSpec().setStatus("text");
    expect(controls.clockStatus.textContent).toBe("text");
  });
});

describe("autoLoadClock", () => {
  it("starts the card without asking for anything", async () => {
    await autoLoadClock();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });
});

describe("wireClockControls", () => {
  it("reloads on submit without leaving the page, and connects the card signals", async () => {
    const event = new Event("submit", { cancelable: true });
    controls.clockForm.dispatchEvent(event);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(event.defaultPrevented).toBe(true);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    expect(signalWiring).toEqual([["clock", bridge]]);
  });

  it.each(["clockPrimaryRange", "clockSecondaryRange"] as const)(
    "%s: dragging only previews the colour, releasing recolours the card and saves",
    (name) => {
      controls[name].dispatchEvent(new Event("input"));
      expect(form.updateClockSwatches).toHaveBeenCalledTimes(1);
      expect(bridge.setStyle).not.toHaveBeenCalled();
      expect(saveSettings).not.toHaveBeenCalled();

      form.readClockStyle.mockReturnValue({ primary: 90, secondary: 10 });
      controls[name].dispatchEvent(new Event("change"));
      expect(bridge.setStyle).toHaveBeenCalledWith(90, 10, false);
      expect(saveSettings).toHaveBeenCalledTimes(1);
    },
  );

  it("switching the minimal box changes the running card and saves", () => {
    form.readClockMinimal.mockReturnValue(true);
    controls.clockMinimalCheckbox.dispatchEvent(new Event("change"));
    expect(bridge.setStyle).toHaveBeenCalledWith(12, 141, true);
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("ticking or clearing the app colours box shows the matching colours and recolours the card", () => {
    controls.clockAppColorsCheckbox.dispatchEvent(new Event("change"));
    expect(form.syncClockColors).toHaveBeenCalledWith(app.style);
    expect(bridge.setStyle).toHaveBeenCalledWith(12, 141, false);
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("follows a change of the app colours while the box is ticked", () => {
    form.readClockFollowsApp.mockReturnValue(true);
    const changed = { primary: 1, secondary: 2 };
    for (const listener of app.listeners) listener(changed, false);
    expect(form.syncClockColors).toHaveBeenCalledWith(changed);
    expect(bridge.setStyle).toHaveBeenCalledWith(12, 141, false);
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("recolours the card on a step of the colour cycle without saving", () => {
    form.readClockFollowsApp.mockReturnValue(true);
    const changed = { primary: 1, secondary: 2 };
    for (const listener of app.listeners) listener(changed, true);
    expect(form.syncClockColors).toHaveBeenCalledWith(changed);
    expect(bridge.setStyle).toHaveBeenCalledWith(12, 141, false);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("ignores a change of the app colours while the box is cleared", () => {
    form.readClockFollowsApp.mockReturnValue(false);
    for (const listener of app.listeners) listener({ primary: 1, secondary: 2 }, false);
    expect(form.syncClockColors).not.toHaveBeenCalled();
    expect(bridge.setStyle).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
  });
});
