import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { FakeControlClass } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control: an EventTarget with plain properties. */
  class FakeControl extends EventTarget {
    value = "";
    textContent = "";
  }
  return { FakeControlClass: FakeControl };
});
type FakeControl = InstanceType<typeof FakeControlClass>;

vi.mock("../elements", () => ({
  brightnessRange: new FakeControlClass(),
  brightnessReadout: new FakeControlClass(),
  ledRange: new FakeControlClass(),
  ledReadout: new FakeControlClass(),
  btnOrient: new FakeControlClass(),
  displayModelSelect: new FakeControlClass(),
  settingsStatus: new FakeControlClass(),
  logger: { info: vi.fn(), error: vi.fn() },
}));
vi.mock("../settings", () => ({ saveSettings: vi.fn(), updateMeta: vi.fn() }));
vi.mock("../applyOrientation", () => ({ applyOrientation: vi.fn() }));
vi.mock("../leds", () => ({ applyLeds: vi.fn(async () => undefined) }));
vi.mock("../appThemeForm", () => ({ onAppStyleChange: vi.fn() }));
vi.mock("../connection", () => ({
  reconnectWithModel: vi.fn(async () => undefined),
}));

import { t } from "../../shared/i18n/translate";
import { onAppStyleChange } from "../appThemeForm";
import { applyOrientation } from "../applyOrientation";
import { reconnectWithModel } from "../connection";
import * as elements from "../elements";
import { handshakeGate } from "../handshakeGate";
import { applyLeds } from "../leds";
import { saveSettings, updateMeta } from "../settings";
import { state } from "../state";
import { digitGroups } from "../../testUtils";
import { wireDisplayControls } from "./display";

const el = elements as unknown as Record<string, FakeControl>;
const setBrightness = vi.fn();

describe("display controls", () => {
  let restyle: () => unknown;
  beforeAll(() => {
    wireDisplayControls();
    restyle = vi.mocked(onAppStyleChange).mock.calls[0]![0] as unknown as () => void;
  });
  beforeEach(() => {
    vi.clearAllMocks();
    state.lcd = null;
  });

  it("gives the LEDs their brightness when its slider is released, and the colours of the app when they change", () => {
    el["ledRange"]!.value = "70";
    el["ledRange"]!.dispatchEvent(new Event("input"));
    expect(digitGroups(el["ledReadout"]!.textContent)).toEqual(["70"]);
    expect(applyLeds).not.toHaveBeenCalled();
    el["ledRange"]!.dispatchEvent(new Event("change"));
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(applyLeds).toHaveBeenCalledTimes(1);
    restyle();
    expect(applyLeds).toHaveBeenCalledTimes(2);
  });

  it("a picked model is saved and used at once, an unknown one is automatic", () => {
    const allow = vi.spyOn(handshakeGate, "allowAgain");
    el["displayModelSelect"]!.value = "xuanfang-3.5";
    el["displayModelSelect"]!.dispatchEvent(new Event("change"));
    expect(state.displayModel).toBe("xuanfang-3.5");
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(reconnectWithModel).toHaveBeenCalledTimes(1);
    expect(allow).toHaveBeenCalledTimes(1);
    el["displayModelSelect"]!.value = "other";
    el["displayModelSelect"]!.dispatchEvent(new Event("change"));
    expect(state.displayModel).toBe("auto");
  });

  it("brightness input updates the readout and meta line without persisting", () => {
    el["brightnessRange"]!.value = "42";
    el["brightnessRange"]!.dispatchEvent(new Event("input"));
    expect(digitGroups(el["brightnessReadout"]!.textContent)).toEqual(["42", "60"]);
    expect(updateMeta).toHaveBeenCalledTimes(1);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("brightness change without a device is clamped and saved for the next connection", () => {
    // Bug this catches: it was only saved along with some later change, else lost at the next start.
    el["brightnessRange"]!.value = "95";
    el["brightnessRange"]!.dispatchEvent(new Event("change"));
    expect(el["brightnessRange"]!.value).toBe("60");
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(setBrightness).not.toHaveBeenCalled();
  });

  it("brightness change with a device sends the clamped level and persists", async () => {
    state.lcd = { setBrightness, capabilities: { dimming: true } } as never;
    setBrightness.mockResolvedValue(undefined);
    el["brightnessRange"]!.value = "95";
    el["brightnessRange"]!.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(saveSettings).toHaveBeenCalledTimes(1));
    expect(setBrightness).toHaveBeenCalledWith(60);
  });

  it("does not turn a display off that cannot be dimmed", async () => {
    state.lcd = { setBrightness, capabilities: { dimming: false } } as never;
    setBrightness.mockResolvedValue(undefined);
    el["brightnessRange"]!.value = "0";
    el["brightnessRange"]!.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(setBrightness).toHaveBeenCalledTimes(1));
    expect(setBrightness.mock.calls[0]![0]).toBeGreaterThan(0);
  });

  it("a failed brightness send is not persisted", async () => {
    state.lcd = { setBrightness, capabilities: { dimming: true } } as never;
    setBrightness.mockRejectedValue(new Error("usb gone"));
    el["brightnessRange"]!.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(elements.logger.error).toHaveBeenCalledWith(expect.stringMatching(/\S/)));
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("orientation apply does nothing without a device and persists after success", async () => {
    el["btnOrient"]!.dispatchEvent(new Event("click"));
    expect(applyOrientation).not.toHaveBeenCalled();
    state.lcd = {} as never;
    vi.mocked(applyOrientation).mockResolvedValue(undefined);
    el["btnOrient"]!.dispatchEvent(new Event("click"));
    await vi.waitFor(() => expect(saveSettings).toHaveBeenCalledTimes(1));
    expect(updateMeta).toHaveBeenCalled();
    expect(elements.logger.info).toHaveBeenCalledWith(expect.stringMatching(/\S/));
  });

  it("says in the dialog that a change did not reach the display, until one does", async () => {
    state.lcd = { setBrightness, capabilities: { dimming: true } } as never;
    setBrightness.mockRejectedValueOnce(new Error("usb gone")).mockResolvedValue(undefined);
    el["brightnessRange"]!.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(el["settingsStatus"]!.textContent).toBe(t("settings.sendFailed")));
    el["brightnessRange"]!.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(el["settingsStatus"]!.textContent).toBe(""));
    vi.mocked(applyOrientation).mockRejectedValueOnce(new Error("usb gone")).mockResolvedValueOnce(undefined);
    el["btnOrient"]!.dispatchEvent(new Event("click"));
    await vi.waitFor(() => expect(el["settingsStatus"]!.textContent).toBe(t("settings.sendFailed")));
    el["btnOrient"]!.dispatchEvent(new Event("click"));
    await vi.waitFor(() => expect(el["settingsStatus"]!.textContent).toBe(""));
  });

  it("a failed orientation send is logged and not persisted", async () => {
    state.lcd = {} as never;
    vi.mocked(applyOrientation).mockRejectedValue(new Error("usb gone"));
    el["btnOrient"]!.dispatchEvent(new Event("click"));
    await vi.waitFor(() => expect(elements.logger.error).toHaveBeenCalledWith(expect.stringMatching(/\S/)));
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("does not flag a level below the maximum as limited", async () => {
    state.lcd = { setBrightness, capabilities: { dimming: true } } as never;
    setBrightness.mockResolvedValue(undefined);
    const info = vi.mocked(elements.logger.info);
    const send = async (value: string, calls: number): Promise<string> => {
      el["brightnessRange"]!.value = value;
      el["brightnessRange"]!.dispatchEvent(new Event("change"));
      await vi.waitFor(() => expect(saveSettings).toHaveBeenCalledTimes(calls));
      return String(info.mock.calls.at(-1)?.[0]);
    };
    const normal = await send("30", 1);
    const limited = await send("95", 2);
    expect(digitGroups(normal)).toEqual(["30"]);
    expect(digitGroups(limited)).toEqual(["60"]);
    // Only the capped level carries the extra "limited" note.
    expect(limited.length).toBeGreaterThan(normal.length);
    expect(limited).toContain("(");
    expect(normal).not.toContain("(");
  });
});

describe("display controls, details", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.lcd = null;
  });

  it("a brightness change without a device refreshes the meta line and reports no failure", async () => {
    el["brightnessRange"]!.value = "30";
    el["brightnessRange"]!.dispatchEvent(new Event("change"));
    await Promise.resolve();
    expect(updateMeta).toHaveBeenCalledTimes(1);
    expect(elements.logger.error).not.toHaveBeenCalled();
  });
});
