import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, bridge, list, form, app } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control that can fire events. */
  class FakeControl extends EventTarget {
    value = "";
    textContent = "";
    disabled = false;
    hidden = false;
    focus = vi.fn();
    setCustomValidity = vi.fn();
  }
  return {
    controls: {
      rssAddBtn: new FakeControl(),
      rssAppColorsCheckbox: new FakeControl(),
      rssFeedInput: new FakeControl(),
      rssFeedList: new FakeControl(),
      rssForm: new FakeControl(),
      rssHue2Range: new FakeControl(),
      rssHueRange: new FakeControl(),
      rssLoadBtn: new FakeControl(),
      rssStatus: new FakeControl(),
      rssThemeSelect: new FakeControl(),
      rssPageSecondsSelect: new FakeControl(),
    },
    bridge: { check: vi.fn(), start: vi.fn(), setStyle: vi.fn(), setPageSeconds: vi.fn(), stop: vi.fn() },
    list: { removed: vi.fn((): string | null => null), show: vi.fn() },
    form: {
      style: vi.fn(() => ({ hue: 10, hue2: 40, theme: "light" })),
      seconds: vi.fn(() => 60),
      swatch: vi.fn(),
      followsApp: vi.fn(() => false),
      syncColors: vi.fn(),
    },
    // The colours of the app: what the window shows, and who asked to hear about changes.
    app: {
      style: { primary: 150, secondary: 60 },
      listeners: [] as Array<(style: { primary: number; secondary: number }, cycleStep: boolean) => void>,
    },
  };
});

vi.mock("./elements", () => controls);
vi.mock("./bridge", () => ({ rss: bridge }));
vi.mock("../../../renderer/elements", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../sourcekit/options/templateCard", () => ({
  startTemplateCard: vi.fn(() => Promise.resolve()),
  removeStoredSecret: vi.fn(() => Promise.resolve()),
  wireCardSignals: vi.fn(),
}));
vi.mock("../../../renderer/settings", () => ({ saveSettings: vi.fn() }));
vi.mock("./feedList", () => ({ removedFeed: list.removed, showRssFeeds: list.show }));
vi.mock("./form", () => ({
  rssColors: {
    controls: {
      hueRange: controls.rssHueRange,
      hue2Range: controls.rssHue2Range,
      themeSelect: controls.rssThemeSelect,
      appColorsCheckbox: controls.rssAppColorsCheckbox,
    },
    shown: form.style,
    followsApp: form.followsApp,
    sync: form.syncColors,
    paint: form.swatch,
  },
  readRssPageSeconds: form.seconds,
}));
vi.mock("../../../renderer/appThemeForm", () => ({
  readAppStyle: vi.fn(() => app.style),
  onAppStyleChange: vi.fn(
    (listener: (style: { primary: number; secondary: number }, cycleStep: boolean) => void) => {
      app.listeners.push(listener);
    },
  ),
}));

import { RSS_MAX_FEEDS } from "../model";
import { logger } from "../../../renderer/elements";
import { autoLoadRss, loadRss, wireRssControls } from "./options";
import { saveSettings } from "../../../renderer/settings";
import { state } from "../../../renderer/state";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { rssState } from "./state";

const FEED = "https://a.example/feed.xml";
const OTHER = "https://b.example/rss";

/** Let pending promises finish. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * The spec the last card start was given.
 * @returns the spec passed to startTemplateCard
 */
function lastSpec() {
  return vi.mocked(startTemplateCard).mock.calls.at(-1)![0];
}

/**
 * Type an address and press Add.
 * @param text the address
 */
async function add(text: string): Promise<void> {
  controls.rssFeedInput.value = text;
  controls.rssAddBtn.dispatchEvent(new Event("click"));
  await settle();
}

/**
 * Press a key in the address field.
 * @param key the key name
 * @returns the keydown event
 */
async function press(key: string): Promise<Event> {
  const event = Object.assign(new Event("keydown", { cancelable: true }), { key });
  controls.rssFeedInput.dispatchEvent(event);
  await settle();
  return event;
}

// Wire the controls once; the listeners stay for every test.
wireRssControls();
const signalWiring = [...vi.mocked(wireCardSignals).mock.calls];

beforeEach(() => {
  vi.clearAllMocks();
  controls.rssFeedInput.value = "";
  controls.rssStatus.textContent = "";
  controls.rssAddBtn.disabled = false;
  controls.rssLoadBtn.disabled = false;
  bridge.check.mockResolvedValue({ ok: true, title: "News", entries: 7 });
  list.removed.mockReturnValue(null);
  Object.assign(state, { screenMode: "test", websiteLoaded: false });
  Object.assign(rssState, { feeds: [] });
});

// Placeholder until a promise hands out its settle function.
const noop = (): void => undefined;

describe("wireRssControls", () => {
  it("connects the painted and connected signals of the template view", () => {
    expect(signalWiring).toEqual([["rss", bridge]]);
  });
});

describe("adding a feed", () => {
  it("checks the address, then adds it to the list, saves and shows it", async () => {
    await add(`  ${FEED}#top  `);
    expect(bridge.check).toHaveBeenCalledWith(FEED);
    expect(rssState.feeds).toEqual([FEED]);
    expect(controls.rssFeedInput.value).toBe("");
    expect(list.show).toHaveBeenCalledWith([FEED]);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(controls.rssStatus.textContent).toContain("7");
    expect(controls.rssAddBtn.disabled).toBe(false);
  });

  it("says so when the feed has no entries yet", async () => {
    bridge.check.mockResolvedValue({ ok: true, title: "", entries: 0 });
    await add(FEED);
    expect(rssState.feeds).toEqual([FEED]);
    expect(controls.rssStatus.textContent).not.toContain("0");
  });

  it("adds feeds in the order they came", async () => {
    await add(FEED);
    await add(OTHER);
    expect(rssState.feeds).toEqual([FEED, OTHER]);
  });

  it("refuses an address that is no http(s) address without asking the server", async () => {
    for (const text of ["", "feed.xml", "ftp://a.example/f", "https://u:p@a.example/f"]) {
      controls.rssStatus.textContent = "";
      await add(text);
      expect(controls.rssStatus.textContent).not.toBe("");
    }
    expect(bridge.check).not.toHaveBeenCalled();
    expect(controls.rssFeedInput.focus).toHaveBeenCalled();
    expect(rssState.feeds).toEqual([]);
  });

  it("refuses an address that is already in the list or when the list is full", async () => {
    rssState.feeds = [FEED];
    await add(FEED);
    expect(controls.rssStatus.textContent).not.toBe("");
    rssState.feeds = Array.from({ length: RSS_MAX_FEEDS }, (_, i) => `https://a.example/${i}`);
    controls.rssStatus.textContent = "";
    await add(OTHER);
    expect(controls.rssStatus.textContent).not.toBe("");
    expect(bridge.check).not.toHaveBeenCalled();
    expect(rssState.feeds).toHaveLength(RSS_MAX_FEEDS);
  });

  it("explains each reason the check gave and keeps the list and the typed address", async () => {
    const messages = new Set<string>();
    for (const reason of ["invalid-url", "unreachable", "http-error", "too-large", "not-feed"]) {
      bridge.check.mockResolvedValue({ ok: false, reason });
      controls.rssStatus.textContent = "";
      await add(FEED);
      expect(controls.rssStatus.textContent).not.toBe("");
      messages.add(controls.rssStatus.textContent);
      expect(controls.rssFeedInput.value).toBe(FEED);
    }
    expect(messages.size).toBe(5);
    expect(rssState.feeds).toEqual([]);
    expect(saveSettings).not.toHaveBeenCalled();
    expect(controls.rssAddBtn.disabled).toBe(false);
  });

  it("shows a failed call and logs it without the address", async () => {
    bridge.check.mockRejectedValue(new Error("Error invoking remote method 'rss:check': Error: boom"));
    await add(FEED);
    expect(controls.rssStatus.textContent).toBe("boom");
    expect(rssState.feeds).toEqual([]);
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain("a.example");
    expect(controls.rssAddBtn.disabled).toBe(false);
  });

  it("refuses an answer that is not a check result", async () => {
    bridge.check.mockResolvedValue({ ok: "maybe" });
    await add(FEED);
    expect(rssState.feeds).toEqual([]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("checks one address at a time", async () => {
    controls.rssFeedInput.value = FEED;
    controls.rssAddBtn.dispatchEvent(new Event("click"));
    controls.rssAddBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(bridge.check).toHaveBeenCalledTimes(1);
  });

  it("adds with Enter and does not submit the form", async () => {
    controls.rssFeedInput.value = FEED;
    const event = await press("Enter");
    expect(event.defaultPrevented).toBe(true);
    expect(rssState.feeds).toEqual([FEED]);
    const other = await press("a");
    expect(other.defaultPrevented).toBe(false);
    expect(bridge.check).toHaveBeenCalledTimes(1);
  });
});

describe("a changed list while the card is on the display", () => {
  it("restarts the card with the new list", async () => {
    Object.assign(state, { screenMode: "rss", websiteLoaded: true });
    await add(FEED);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("leaves the display alone when the card is not running", async () => {
    await add(FEED);
    Object.assign(state, { screenMode: "rss", websiteLoaded: false });
    await add(OTHER);
    Object.assign(state, { screenMode: "weather", websiteLoaded: true });
    await add("https://c.example/feed");
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(removeStoredSecret).not.toHaveBeenCalled();
  });
});

/**
 * Click a remove button.
 * @param url the address the click resolves to
 */
async function clickRemove(url: string | null): Promise<void> {
  list.removed.mockReturnValue(url);
  controls.rssFeedList.dispatchEvent(new Event("click"));
  await settle();
}

describe("removing a feed", () => {
  it("takes the feed off the list, saves and redraws", async () => {
    rssState.feeds = [FEED, OTHER];
    await clickRemove(FEED);
    expect(rssState.feeds).toEqual([OTHER]);
    expect(list.show).toHaveBeenCalledWith([OTHER]);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(controls.rssStatus.textContent).toBe("");
  });

  it("ignores a click that is no remove button", async () => {
    rssState.feeds = [FEED];
    await clickRemove(null);
    expect(rssState.feeds).toEqual([FEED]);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("restarts a running card with the remaining feeds", async () => {
    rssState.feeds = [FEED, OTHER];
    Object.assign(state, { screenMode: "rss", websiteLoaded: true });
    await clickRemove(FEED);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    expect(removeStoredSecret).not.toHaveBeenCalled();
  });

  it("takes a running card off the display when the last feed goes", async () => {
    rssState.feeds = [FEED];
    Object.assign(state, { screenMode: "rss", websiteLoaded: true });
    await clickRemove(FEED);
    expect(startTemplateCard).not.toHaveBeenCalled();
    const spec = vi.mocked(removeStoredSecret).mock.calls[0]![0];
    await spec.clear();
    expect(bridge.stop).toHaveBeenCalledTimes(1);
    await expect(spec.refresh()).resolves.toBeUndefined();
    spec.setStatus("x");
    expect(controls.rssStatus.textContent).toBe("x");
  });
});

describe("loading the card", () => {
  it("starts the template with the list and the picked colours", async () => {
    rssState.feeds = [FEED, OTHER];
    await loadRss();
    const spec = lastSpec();
    expect(spec).toMatchObject({ mode: "rss", bridge, loadButton: controls.rssLoadBtn });
    await spec.start();
    expect(bridge.start).toHaveBeenCalledWith([FEED, OTHER], 10, 40, "light", 60);
  });

  it("keeps the Load button disabled while there are no feeds", async () => {
    await loadRss();
    expect(lastSpec().keepLoadButtonDisabled?.()).toBe(true);
    rssState.feeds = [FEED];
    expect(lastSpec().keepLoadButtonDisabled?.()).toBe(false);
  });

  it("starts by itself only when feeds are saved", async () => {
    await autoLoadRss();
    expect(startTemplateCard).not.toHaveBeenCalled();
    rssState.feeds = [FEED];
    await autoLoadRss();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("loads on submit when there are feeds", async () => {
    const empty = new Event("submit", { cancelable: true });
    controls.rssForm.dispatchEvent(empty);
    expect(empty.defaultPrevented).toBe(true);
    expect(startTemplateCard).not.toHaveBeenCalled();
    rssState.feeds = [FEED];
    controls.rssForm.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });
});

describe("the time per page", () => {
  it("sends the picked time to the card without a new request and saves it", () => {
    controls.rssPageSecondsSelect.dispatchEvent(new Event("change"));
    expect(bridge.setPageSeconds).toHaveBeenCalledWith(60);
    expect(bridge.start).not.toHaveBeenCalled();
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });
});

describe("the colours", () => {
  it("previews while dragging and recolours the card on release", () => {
    controls.rssHueRange.dispatchEvent(new Event("input"));
    expect(form.swatch).toHaveBeenCalledTimes(1);
    expect(bridge.setStyle).not.toHaveBeenCalled();
    controls.rssHueRange.dispatchEvent(new Event("change"));
    expect(bridge.setStyle).toHaveBeenCalledWith(10, 40, "light");
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("does the same for the secondary colour", () => {
    controls.rssHue2Range.dispatchEvent(new Event("input"));
    expect(form.swatch).toHaveBeenCalledTimes(1);
    expect(bridge.setStyle).not.toHaveBeenCalled();
    controls.rssHue2Range.dispatchEvent(new Event("change"));
    expect(bridge.setStyle).toHaveBeenCalledWith(10, 40, "light");
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("recolours the card when the theme changes", () => {
    controls.rssThemeSelect.dispatchEvent(new Event("change"));
    expect(form.swatch).toHaveBeenCalledTimes(1);
    expect(bridge.setStyle).toHaveBeenCalledWith(10, 40, "light");
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });
});

describe("the colour of the app", () => {
  it("ticking or clearing the box shows the matching colour and recolours the card", () => {
    controls.rssAppColorsCheckbox.dispatchEvent(new Event("change"));
    expect(form.syncColors).toHaveBeenCalledWith(app.style);
    expect(bridge.setStyle).toHaveBeenCalledWith(10, 40, "light");
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("follows a change of the app colours while the box is ticked", () => {
    form.followsApp.mockReturnValue(true);
    const changed = { primary: 1, secondary: 2 };
    for (const listener of app.listeners) listener(changed, false);
    expect(form.syncColors).toHaveBeenCalledWith(changed);
    expect(bridge.setStyle).toHaveBeenCalledWith(10, 40, "light");
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("recolours the card on a step of the colour cycle without saving", () => {
    form.followsApp.mockReturnValue(true);
    const changed = { primary: 1, secondary: 2 };
    for (const listener of app.listeners) listener(changed, true);
    expect(form.syncColors).toHaveBeenCalledWith(changed);
    expect(bridge.setStyle).toHaveBeenCalledWith(10, 40, "light");
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("ignores a change of the app colours while the box is cleared", () => {
    form.followsApp.mockReturnValue(false);
    for (const listener of app.listeners) listener({ primary: 1, secondary: 2 }, false);
    expect(form.syncColors).not.toHaveBeenCalled();
    expect(bridge.setStyle).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
  });
});

describe("adding a feed, details", () => {
  it("tells why an address is no usable feed address, in words", async () => {
    await add("feed.xml");
    expect(controls.rssStatus.textContent).toMatch(/\S/);
  });

  it("clears an earlier complaint of the address field", async () => {
    await add(FEED);
    expect(controls.rssFeedInput.setCustomValidity).toHaveBeenLastCalledWith("");
  });

  it("shows progress while the feed is checked", async () => {
    let answer: (value: unknown) => void = noop;
    bridge.check.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    controls.rssFeedInput.value = FEED;
    controls.rssAddBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(controls.rssAddBtn.disabled).toBe(true);
    expect(controls.rssStatus.textContent).toMatch(/\S/);
    answer({ ok: true, title: "News", entries: 7 });
    await settle();
  });

  it("confirms a feed without entries with a message", async () => {
    bridge.check.mockResolvedValue({ ok: true, title: "", entries: 0 });
    await add(FEED);
    expect(controls.rssStatus.textContent).toMatch(/\S/);
  });
});
