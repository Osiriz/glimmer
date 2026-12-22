import { beforeEach, describe, expect, it, vi } from "vitest";
import { CLOCK_DEFAULT_MINIMAL, CLOCK_DEFAULT_STYLE } from "../model";
import { ClockService } from "./service";

const onCard = vi.fn();
let service: ClockService;
const defaultLook = { style: CLOCK_DEFAULT_STYLE, minimal: CLOCK_DEFAULT_MINIMAL };

beforeEach(() => {
  vi.clearAllMocks();
  service = new ClockService({ onCard });
});

describe("start", () => {
  it("publishes the card with the given look at once", () => {
    service.start({ style: { primary: 3, secondary: 200 }, minimal: true });
    expect(onCard).toHaveBeenCalledTimes(1);
    expect(onCard).toHaveBeenCalledWith({ style: { primary: 3, secondary: 200 }, minimal: true });
  });

  it("publishes again on every start, also with the same look (the view was closed in between)", () => {
    service.start(defaultLook);
    service.stop();
    service.start(defaultLook);
    expect(onCard).toHaveBeenCalledTimes(2);
  });

  it("publishes a restart without a stop as well, since the page may have been reloaded", () => {
    service.start(defaultLook);
    service.start(defaultLook);
    expect(onCard).toHaveBeenCalledTimes(2);
  });
});

describe("setStyle", () => {
  it("recolours the running card right away", () => {
    service.start(defaultLook);
    service.setStyle({ style: { primary: 100, secondary: 50 }, minimal: false });
    expect(onCard).toHaveBeenLastCalledWith({ style: { primary: 100, secondary: 50 }, minimal: false });
    expect(onCard).toHaveBeenCalledTimes(2);
  });

  it("switches the running card to the minimal variant right away", () => {
    service.start(defaultLook);
    service.setStyle({ style: CLOCK_DEFAULT_STYLE, minimal: true });
    expect(onCard).toHaveBeenLastCalledWith({ style: CLOCK_DEFAULT_STYLE, minimal: true });
    expect(onCard).toHaveBeenCalledTimes(2);
  });

  it("does not touch the display when the look did not change", () => {
    service.start(defaultLook);
    service.setStyle({ style: { ...CLOCK_DEFAULT_STYLE }, minimal: CLOCK_DEFAULT_MINIMAL });
    expect(onCard).toHaveBeenCalledTimes(1);
  });

  it("publishes nothing while the mode is not shown, but the next start uses the new look", () => {
    service.setStyle({ style: { primary: 9, secondary: 8 }, minimal: true });
    expect(onCard).not.toHaveBeenCalled();
    service.start({ style: { primary: 1, secondary: 2 }, minimal: false });
    service.stop();
    service.setStyle({ style: { primary: 9, secondary: 8 }, minimal: true });
    expect(onCard).toHaveBeenCalledTimes(1);
  });
});

describe("stop and refreshSoon", () => {
  it("stop publishes nothing", () => {
    service.start(defaultLook);
    onCard.mockClear();
    service.stop();
    expect(onCard).not.toHaveBeenCalled();
  });

  it("refreshSoon has nothing to do: the page reads the clock itself", () => {
    service.start(defaultLook);
    onCard.mockClear();
    service.refreshSoon();
    expect(onCard).not.toHaveBeenCalled();
  });
});
