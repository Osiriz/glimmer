import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../renderer/elements", () => ({
  connectedBadge: { hidden: true },
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../renderer/scene", () => ({
  prepareWebsiteScene: vi.fn(),
  resetPixelDiff: vi.fn(),
}));
vi.mock("../../renderer/settings", () => ({ saveSettings: vi.fn() }));
vi.mock("../../renderer/website", () => ({ cardPainted: vi.fn(), holdForCard: vi.fn() }));

import * as elements from "../../renderer/elements";
import { prepareWebsiteScene, resetPixelDiff } from "../../renderer/scene";
import { saveSettings } from "../../renderer/settings";
import { state } from "../../renderer/state";
import { removeStoredSecret, setCardConnected, startTemplateCard, wireCardSignals } from "./templateCard";
import type { TemplateCardBridge } from "./templateCard";
import { cardPainted, holdForCard } from "../../renderer/website";

/**
 * A fake preload bridge that keeps the callbacks the card registers.
 * @returns the bridge and functions that fire its events
 */
function fakeBridge() {
  let rendered: (() => void) | null = null;
  let connected: ((value: boolean) => void) | null = null;
  const bridge: TemplateCardBridge = {
    stop: vi.fn(),
    onRendered: (callback) => void (rendered = callback),
    onConnected: (callback) => void (connected = callback),
  };
  return { bridge, fireRendered: () => rendered?.(), fireConnected: (value: boolean) => connected?.(value) };
}

/**
 * The spec of a Steam-like source with recording fakes.
 * @param overrides parts of the spec to replace
 * @returns the spec and its fakes
 */
function setup(overrides: Partial<Parameters<typeof startTemplateCard>[0]> = {}) {
  const { bridge } = fakeBridge();
  const loadButton = { disabled: false };
  const statuses: string[] = [];
  const buttonStates: boolean[] = [];
  const start = vi.fn(() => {
    buttonStates.push(loadButton.disabled);
    return Promise.resolve();
  });
  const spec = {
    mode: "steam" as const,
    label: "Steam",
    bridge,
    loadButton,
    setStatus: (text: string) => void statuses.push(text),
    start,
    ...overrides,
  };
  return { spec, bridge, loadButton, statuses, start, buttonStates };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.screenMode = "test";
  state.activeView = null;
  elements.connectedBadge.hidden = true;
});

describe("setCardConnected", () => {
  it("shows the badge for a connected card and hides it otherwise", () => {
    setCardConnected(true);
    expect(elements.connectedBadge.hidden).toBe(false);
    setCardConnected(false);
    expect(elements.connectedBadge.hidden).toBe(true);
  });
});

describe("startTemplateCard", () => {
  beforeEach(() => {
    state.screenMode = "steam";
  });

  it("starts nothing for a source that is not selected any more", async () => {
    // Bug this catches: another source was selected while the form still stored a key. The card took the mode back, but
    // not the dropdown, and the display showed something else than the window said.
    state.screenMode = "weather";
    state.activeView = "weather";
    const t = setup();
    expect(await startTemplateCard(t.spec)).toBeNull();
    expect(t.start).not.toHaveBeenCalled();
    expect(state).toMatchObject({ screenMode: "weather", activeView: "weather" });
    expect(holdForCard).not.toHaveBeenCalled();
    expect(t.loadButton.disabled).toBe(false);
  });

  it("prepares the scene, starts, and shows the card", async () => {
    const t = setup();
    await startTemplateCard(t.spec);
    expect(state.screenMode).toBe("steam");
    expect(state.activeView).toBe("steam");
    expect(prepareWebsiteScene).toHaveBeenCalledTimes(1);
    expect(resetPixelDiff).toHaveBeenCalledTimes(1);
    // Only before start(): the card may be painted before start() resolves, and nothing may hold it back then.
    expect(holdForCard).toHaveBeenCalledTimes(1);
    expect(vi.mocked(holdForCard).mock.invocationCallOrder[0]).toBeLessThan(
      t.start.mock.invocationCallOrder[0] ?? 0,
    );
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(t.statuses).toEqual([""]);
    expect(t.bridge.stop).not.toHaveBeenCalled();
  });

  it("keeps the load button disabled while starting and enables it afterwards", async () => {
    const t = setup();
    await startTemplateCard(t.spec);
    expect(t.buttonStates).toEqual([true]);
    expect(t.loadButton.disabled).toBe(false);
  });

  it("undoes the preparation and reports the reason when the start fails", async () => {
    const t = setup({
      start: vi.fn(() =>
        Promise.reject(new Error("Error invoking remote method 'steam:start': Error: No key")),
      ),
    });
    expect(await startTemplateCard(t.spec)).toBe("No key");
    expect(state.activeView).toBeNull();
    expect(t.bridge.stop).toHaveBeenCalledTimes(1);
    expect(elements.connectedBadge.hidden).toBe(true);
    expect(t.statuses).toEqual(["No key"]);
    expect(elements.logger.error).toHaveBeenCalledTimes(1);
    expect(saveSettings).not.toHaveBeenCalled();
    expect(t.loadButton.disabled).toBe(false);
  });

  it("leaves the new mode's state alone when the user switched mode during a successful start", async () => {
    const t = setup({
      start: vi.fn(() => {
        state.screenMode = "gallery";
        return Promise.resolve();
      }),
    });
    expect(await startTemplateCard(t.spec)).toBeNull();
    expect(saveSettings).not.toHaveBeenCalled();
    expect(t.statuses).toEqual([]);
    expect(t.loadButton.disabled).toBe(false);
  });

  it("leaves the new mode's state alone when the user switched mode during a failing start", async () => {
    state.activeView = null;
    const t = setup({
      start: vi.fn(() => {
        state.screenMode = "gallery";
        state.activeView = "gallery";
        return Promise.reject(new Error("late"));
      }),
    });
    expect(await startTemplateCard(t.spec)).toBeNull();
    expect(state.activeView).toBe("gallery");
    expect(t.bridge.stop).not.toHaveBeenCalled();
    expect(t.statuses).toEqual([]);
  });

  it("does not let an aborted start end the newer start of the same source", async () => {
    // Bug this catches: away from a source and back while it was still starting. The old start took the mode for its
    // own, stopped the source and with it the new start: the source was selected, but not on the display.
    const settle: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
    const t = setup({
      start: vi.fn(() => new Promise<void>((resolve, reject) => void settle.push({ resolve, reject }))),
    });
    const first = startTemplateCard(t.spec);
    const second = startTemplateCard(t.spec);

    settle[0]!.reject(new Error("aborted"));
    expect(await first).toBeNull();
    expect(state.activeView).toBe("steam");
    expect(t.bridge.stop).not.toHaveBeenCalled();
    expect(t.statuses).toEqual([]);
    // The newer start still runs.
    expect(t.loadButton.disabled).toBe(true);

    settle[1]!.resolve();
    expect(await second).toBeNull();
    expect(state.activeView).toBe("steam");
    expect(t.statuses).toEqual([""]);
    expect(t.loadButton.disabled).toBe(false);
  });

  it("enables the load button of a source that was left while it was starting", async () => {
    const settle: Array<() => void> = [];
    const left = setup({ start: vi.fn(() => new Promise<void>((resolve) => void settle.push(resolve))) });
    const leaving = startTemplateCard(left.spec);
    state.screenMode = "weather";
    await startTemplateCard(setup({ mode: "weather" }).spec);
    settle[0]!();
    await leaving;
    expect(left.loadButton.disabled).toBe(false);
  });
});

describe("removeStoredSecret", () => {
  it("takes the card off the display, confirms and refreshes the form", async () => {
    Object.assign(state, { screenMode: "steam", activeView: "steam" });
    elements.connectedBadge.hidden = false;
    const statuses: string[] = [];
    const refresh = vi.fn(() => Promise.resolve());
    await removeStoredSecret({
      source: "steam",
      clear: () => Promise.resolve(),
      setStatus: (text) => void statuses.push(text),
      message: "deleted",
      refresh,
    });
    expect(state.activeView).toBeNull();
    expect(elements.connectedBadge.hidden).toBe(true);
    expect(statuses).toEqual(["deleted"]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("reports a failure, keeps the card state and still refreshes the form", async () => {
    Object.assign(state, { screenMode: "steam", activeView: "steam" });
    const statuses: string[] = [];
    const refresh = vi.fn(() => Promise.resolve());
    await removeStoredSecret({
      source: "steam",
      clear: () => Promise.reject(new Error("Error invoking remote method 'x:y': disk full")),
      setStatus: (text) => void statuses.push(text),
      message: "deleted",
      refresh,
    });
    expect(state.activeView).toBe("steam");
    expect(statuses).toEqual(["disk full"]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("leaves the card of another source alone when the mode was switched while the secret was deleted", async () => {
    // Bug this catches: the late answer closed the page of the new source, whose card then never reached the display.
    Object.assign(state, { screenMode: "steam", activeView: "steam" });
    const { bridge, fireRendered } = fakeBridge();
    wireCardSignals("weather", bridge);
    const finish: Array<() => void> = [];
    const statuses: string[] = [];
    const removing = removeStoredSecret({
      source: "steam",
      clear: () => new Promise<void>((resolve) => void finish.push(resolve)),
      setStatus: (text) => void statuses.push(text),
      message: "deleted",
      refresh: () => Promise.resolve(),
    });
    state.screenMode = "weather";
    await startTemplateCard(setup({ mode: "weather", bridge }).spec);
    setCardConnected(true);
    finish[0]!();
    await removing;
    fireRendered();
    expect(state.activeView).toBe("weather");
    expect(cardPainted).toHaveBeenCalledTimes(1);
    expect(elements.connectedBadge.hidden).toBe(false);
    // The form of the first source still says what happened.
    expect(statuses).toEqual(["deleted"]);
  });
});

describe("wireCardSignals", () => {
  it("captures a frame when the active card was painted", () => {
    const { bridge, fireRendered } = fakeBridge();
    wireCardSignals("weather", bridge);
    state.screenMode = "weather";
    state.activeView = "weather";
    fireRendered();
    expect(cardPainted).toHaveBeenCalledTimes(1);
  });

  it("ignores a painted card of a source that is not active or not loaded", () => {
    const { bridge, fireRendered } = fakeBridge();
    wireCardSignals("weather", bridge);
    state.screenMode = "steam";
    state.activeView = "steam";
    fireRendered();
    state.screenMode = "weather";
    state.activeView = null;
    fireRendered();
    expect(cardPainted).not.toHaveBeenCalled();
  });

  it("shows the badge only for the active source", () => {
    const { bridge, fireConnected } = fakeBridge();
    wireCardSignals("unraid", bridge);
    state.screenMode = "unraid";
    fireConnected(true);
    expect(elements.connectedBadge.hidden).toBe(false);
    fireConnected(false);
    expect(elements.connectedBadge.hidden).toBe(true);
    state.screenMode = "steam";
    fireConnected(true);
    expect(elements.connectedBadge.hidden).toBe(true);
  });
});
