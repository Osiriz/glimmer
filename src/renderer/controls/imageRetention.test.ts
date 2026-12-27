import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { button } = vi.hoisted(() => ({
  button: Object.assign(new EventTarget(), { textContent: "" }),
}));
vi.mock("../elements", () => ({ logger: { info: vi.fn() }, retentionBtn: button }));
vi.mock("../sceneCore", async (original) => ({ ...(await original<object>()), renderDiff: vi.fn() }));

import { RETENTION_DURATION_MS, RETENTION_TICK_MS } from "../../shared/display/imageRetention";
import { t } from "../../shared/i18n/translate";
import { Orientation, TURING_3_5_SIZE } from "../../shared/display/panelDriver";
import { digitGroups } from "../../testUtils";
import { connection } from "../connectionMachine";
import { renderDiff } from "../sceneCore";
import { sceneState } from "../sceneState";
import { state } from "../state";
import { wireImageRetention } from "./imageRetention";

const loop = { isBusy: false, submit: vi.fn<(frame: Uint8Array) => void>() };
const click = (): boolean => button.dispatchEvent(new Event("click"));
// The value all bytes of a sent picture have, null for a mixed one.
const shades = (): (number | null)[] =>
  loop.submit.mock.calls.map(([frame]) => (frame.every((byte) => byte === frame[0]) ? frame[0]! : null));

beforeAll(() => wireImageRetention());

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  loop.isBusy = false;
  connection.ended();
  button.textContent = "";
  Object.assign(state, {
    lcd: {},
    sendLoop: loop,
    displaySize: TURING_3_5_SIZE,
    currentOrientation: Orientation.PORTRAIT,
  });
  Object.assign(sceneState, {
    frameDirty: false,
  });
});

afterEach(() => {
  if (sceneState.retentionRunning) click();
  Object.assign(state, { lcd: null, sendLoop: null });
  vi.useRealTimers();
});

describe("image retention", () => {
  it("sends full white and full black pictures in turn, starting at once", () => {
    click();
    expect(sceneState.retentionRunning).toBe(true);
    vi.advanceTimersByTime(2 * RETENTION_TICK_MS);
    expect(shades()).toEqual([0xff, 0x00, 0xff]);
    expect(loop.submit.mock.calls[0]![0].byteLength).toBe(320 * 480 * 2);
  });

  it("waits until the last picture is through, so that none is skipped", () => {
    click();
    loop.isBusy = true;
    vi.advanceTimersByTime(4 * RETENTION_TICK_MS);
    expect(shades()).toEqual([0xff]);
    loop.isBusy = false;
    vi.advanceTimersByTime(RETENTION_TICK_MS);
    expect(shades()).toEqual([0xff, 0x00]);
  });

  it("counts down and gives the panel back after one minute", () => {
    click();
    expect(digitGroups(button.textContent)).toEqual(["60"]);
    vi.advanceTimersByTime(18_000);
    expect(digitGroups(button.textContent)).toEqual(["42"]);
    vi.advanceTimersByTime(RETENTION_DURATION_MS - 18_000 - RETENTION_TICK_MS);
    expect(sceneState.retentionRunning).toBe(true);
    expect(renderDiff).not.toHaveBeenCalled();

    vi.advanceTimersByTime(RETENTION_TICK_MS);
    expect(sceneState.retentionRunning).toBe(false);
    expect(sceneState.frameDirty).toBe(true);
    expect(renderDiff).toHaveBeenCalledTimes(1);
    expect(button.textContent).toBe(t("settings.retentionStart"));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ends early with a second click and starts with white and the full minute again", () => {
    click();
    vi.advanceTimersByTime(20_000);
    click();
    expect(sceneState.retentionRunning).toBe(false);
    expect(renderDiff).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    loop.submit.mockClear();
    click();
    expect(shades()).toEqual([0xff]);
    expect(digitGroups(button.textContent)).toEqual(["60"]);
  });

  it("does nothing without a display", () => {
    state.lcd = null;
    click();
    expect(sceneState.retentionRunning).toBe(false);
    expect(renderDiff).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["is lost", () => (state.lcd = null)],
    ["is opened again", () => connection.beginConnect()],
    ["is closing", () => connection.beginDisconnect()],
  ])("ends without another picture when the connection %s", (_name, change) => {
    click();
    change();
    vi.advanceTimersByTime(RETENTION_TICK_MS);
    expect(sceneState.retentionRunning).toBe(false);
    expect(loop.submit).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sends nothing while there is no send loop, and starts with white once there is one", () => {
    state.sendLoop = null;
    click();
    expect(loop.submit).not.toHaveBeenCalled();
    Object.assign(state, { sendLoop: loop });
    vi.advanceTimersByTime(RETENTION_TICK_MS);
    expect(shades()).toEqual([0xff]);
  });
});
