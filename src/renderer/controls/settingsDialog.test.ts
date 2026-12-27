import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { FakeControlClass } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control: an EventTarget with plain properties. */
  class FakeControl extends EventTarget {
    value = "";
    textContent = "";
    showModalCalls = 0;
    closeCalls = 0;
    showModal(): void {
      this.showModalCalls++;
    }
    close(): void {
      this.closeCalls++;
    }
    getBoundingClientRect(): DOMRectReadOnly {
      return { left: 100, right: 500, top: 50, bottom: 450 } as DOMRectReadOnly;
    }
  }
  return { FakeControlClass: FakeControl };
});
type FakeControl = InstanceType<typeof FakeControlClass>;

vi.mock("../elements", () => {
  return {
    appColorCycleCheckbox: new FakeControlClass(),
    appColorsResetBtn: new FakeControlClass(),
    appPrimaryRange: new FakeControlClass(),
    appSecondaryRange: new FakeControlClass(),
    appWindowColorsCheckbox: new FakeControlClass(),
    darkModeCheckbox: new FakeControlClass(),
    darkModeFromInput: new FakeControlClass(),
    darkModeToInput: new FakeControlClass(),
    logger: { info: vi.fn() },
    settingsCloseBtn: new FakeControlClass(),
    settingsDialog: new FakeControlClass(),
    settingsOpenBtn: new FakeControlClass(),
  };
});
vi.mock("./imageRetention", () => ({ wireImageRetention: vi.fn() }));
vi.mock("../settings", () => ({ saveSettings: vi.fn() }));
vi.mock("../darkModeForm", () => ({ darkModeChanged: vi.fn() }));
vi.mock("../appThemeForm", () => ({
  applyAppTheme: vi.fn(),
  colorCycleToggled: vi.fn(),
  notifyAppStyleChange: vi.fn(),
  resetAppColors: vi.fn(),
  windowColorsToggled: vi.fn(),
}));

import * as elements from "../elements";
import {
  applyAppTheme,
  colorCycleToggled,
  notifyAppStyleChange,
  resetAppColors,
  windowColorsToggled,
} from "../appThemeForm";
import { darkModeChanged } from "../darkModeForm";
import { wireImageRetention } from "./imageRetention";
import { saveSettings } from "../settings";
import { sceneState } from "../sceneState";
import { state } from "../state";
import { wireSettingsDialog } from "./settingsDialog";

const el = elements as unknown as Record<string, FakeControl>;

describe("settings dialog", () => {
  beforeAll(() => {
    wireSettingsDialog();
    expect(wireImageRetention).toHaveBeenCalledTimes(1);
  });
  beforeEach(() => {
    vi.clearAllMocks();
    // The fake controls live for the whole file: reset their counters so no test depends on the order.
    el["settingsDialog"]!.showModalCalls = 0;
    el["settingsDialog"]!.closeCalls = 0;
    sceneState.pixelDiff = null;
    state.lcd = null;
  });

  it("opens modally and closes via the close button", () => {
    el["settingsOpenBtn"]!.dispatchEvent(new Event("click"));
    expect(el["settingsDialog"]!.showModalCalls).toBe(1);
    el["settingsCloseBtn"]!.dispatchEvent(new Event("click"));
    expect(el["settingsDialog"]!.closeCalls).toBe(1);
  });

  it("closes on a backdrop click but not on a click inside", () => {
    const dialog = el["settingsDialog"]!;
    const before = dialog.closeCalls;
    // target === dialog and the point is outside its box: the backdrop.
    const backdrop = new Event("click");
    Object.defineProperty(backdrop, "clientX", { value: 10 });
    Object.defineProperty(backdrop, "clientY", { value: 10 });
    dialog.dispatchEvent(backdrop);
    expect(dialog.closeCalls).toBe(before + 1);
    // Click on a child: target differs from the dialog itself.
    const child = new FakeControlClass();
    const inner = new Event("click");
    Object.defineProperty(inner, "target", { value: child });
    dialog.dispatchEvent(inner);
    expect(dialog.closeCalls).toBe(before + 1);
  });

  it("app colours: the window follows the slider while it moves, the colours are saved on release and the cards told", () => {
    for (const name of ["appPrimaryRange", "appSecondaryRange"]) {
      vi.clearAllMocks();
      el[name]!.dispatchEvent(new Event("input"));
      expect(applyAppTheme).toHaveBeenCalledTimes(1);
      expect(saveSettings).not.toHaveBeenCalled();
      expect(notifyAppStyleChange).not.toHaveBeenCalled();
      el[name]!.dispatchEvent(new Event("change"));
      expect(saveSettings).toHaveBeenCalledTimes(1);
      expect(notifyAppStyleChange).toHaveBeenCalledTimes(1);
    }
  });

  it("Windows colours: the box switches the colours and saves the choice", () => {
    el["appWindowColorsCheckbox"]!.dispatchEvent(new Event("change"));
    expect(windowColorsToggled).toHaveBeenCalledTimes(1);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(vi.mocked(windowColorsToggled).mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(saveSettings).mock.invocationCallOrder[0]!,
    );
  });

  it("colour cycle: the box starts or ends it and saves the choice", () => {
    el["appColorCycleCheckbox"]!.dispatchEvent(new Event("change"));
    expect(colorCycleToggled).toHaveBeenCalledTimes(1);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(vi.mocked(colorCycleToggled).mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(saveSettings).mock.invocationCallOrder[0]!,
    );
  });

  it("dark mode: the switch and both times take the setting over and save it", () => {
    for (const name of ["darkModeCheckbox", "darkModeFromInput", "darkModeToInput"]) {
      vi.clearAllMocks();
      el[name]!.dispatchEvent(new Event("change"));
      expect(darkModeChanged).toHaveBeenCalledTimes(1);
      expect(saveSettings).toHaveBeenCalledTimes(1);
      expect(vi.mocked(darkModeChanged).mock.invocationCallOrder[0]!).toBeLessThan(
        vi.mocked(saveSettings).mock.invocationCallOrder[0]!,
      );
    }
  });

  it("restore button: back to the default colours, saved", () => {
    el["appColorsResetBtn"]!.dispatchEvent(new Event("click"));
    expect(resetAppColors).toHaveBeenCalledTimes(1);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(vi.mocked(resetAppColors).mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(saveSettings).mock.invocationCallOrder[0]!,
    );
  });
});
