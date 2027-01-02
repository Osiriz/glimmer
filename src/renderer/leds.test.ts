import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./elements", () => ({ ledRange: { value: "100" }, logger: { warn: vi.fn() } }));
vi.mock("./appThemeForm", () => ({ readAppStyle: () => ({ primary: 128, secondary: 0 }) }));

import { logger } from "./elements";
import { applyLeds } from "./leds";
import { state } from "./state";

const setLedColor = vi.fn(async () => undefined);

describe("applyLeds", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.lcd = null;
  });

  it("sends the primary colour to a display with LEDs", async () => {
    state.lcd = { setLedColor, capabilities: { leds: true } } as never;
    await applyLeds();
    expect(setLedColor).toHaveBeenCalledWith([0, 255, 255]);
  });

  it("leaves a display without LEDs, one that cannot take a colour and no display alone", async () => {
    await applyLeds();
    state.lcd = { setLedColor, capabilities: {} } as never;
    await applyLeds();
    state.lcd = { capabilities: { leds: true } } as never;
    await applyLeds();
    expect(setLedColor).not.toHaveBeenCalled();
  });

  it("logs a colour that could not be sent", async () => {
    state.lcd = { setLedColor, capabilities: { leds: true } } as never;
    setLedColor.mockRejectedValueOnce(new Error("EIO"));
    await applyLeds();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
