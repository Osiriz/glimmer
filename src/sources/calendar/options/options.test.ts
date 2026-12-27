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
      calendarAddBtn: new FakeControl(),
      calendarFileInput: Object.assign(new FakeControl(), { files: null as unknown, click: vi.fn() }),
      calendarImportBtn: new FakeControl(),
      calendarAppColorsCheckbox: new FakeControl(),
      calendarUrlInput: new FakeControl(),
      calendarListEl: new FakeControl(),
      calendarForm: new FakeControl(),
      calendarHue2Range: new FakeControl(),
      calendarHueRange: new FakeControl(),
      calendarLoadBtn: new FakeControl(),
      calendarStatus: new FakeControl(),
      calendarThemeSelect: new FakeControl(),
    },
    bridge: {
      add: vi.fn(),
      import: vi.fn(),
      remove: vi.fn(),
      start: vi.fn(),
      setStyle: vi.fn(),
      stop: vi.fn(),
    },
    list: { removed: vi.fn((): string | null => null), show: vi.fn() },
    form: {
      style: vi.fn(() => ({ hue: 10, hue2: 40, theme: "light" })),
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
vi.mock("./bridge", () => ({ calendar: bridge }));
vi.mock("../../../renderer/elements", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../sourcekit/options/templateCard", () => ({
  startTemplateCard: vi.fn(() => Promise.resolve()),
  removeStoredSecret: vi.fn(() => Promise.resolve()),
  wireCardSignals: vi.fn(),
}));
vi.mock("../../../renderer/settings", () => ({ saveSettings: vi.fn() }));
vi.mock("./calendarList", () => ({ removedCalendar: list.removed, showCalendarList: list.show }));
vi.mock("./form", () => ({
  calendarColors: {
    controls: {
      hueRange: controls.calendarHueRange,
      hue2Range: controls.calendarHue2Range,
      themeSelect: controls.calendarThemeSelect,
      appColorsCheckbox: controls.calendarAppColorsCheckbox,
    },
    shown: form.style,
    followsApp: form.followsApp,
    sync: form.syncColors,
    paint: form.swatch,
  },
}));
vi.mock("../../../renderer/appThemeForm", () => ({
  readAppStyle: vi.fn(() => app.style),
  onAppStyleChange: vi.fn(
    (listener: (style: { primary: number; secondary: number }, cycleStep: boolean) => void) => {
      app.listeners.push(listener);
    },
  ),
}));

import { CALENDAR_FILE_MAX_BYTES, CALENDAR_MAX, CALENDAR_REJECT_REASONS } from "../model";
import type { CalendarEntry } from "../model";
import { logger } from "../../../renderer/elements";
import { autoLoadCalendar, loadCalendar, wireCalendarControls } from "./options";
import { saveSettings } from "../../../renderer/settings";
import { state } from "../../../renderer/state";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { calendarState } from "./state";

const URL_A = "https://a.example/private-token/basic.ics";
const FAMILY: CalendarEntry = { id: "a".repeat(32), kind: "url", name: "Family" };
const WASTE: CalendarEntry = { id: "b".repeat(32), kind: "file", name: "Waste" };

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
  controls.calendarUrlInput.value = text;
  controls.calendarAddBtn.dispatchEvent(new Event("click"));
  await settle();
}

/**
 * Press a key in the address field.
 * @param key the key name
 * @returns the keydown event
 */
async function press(key: string): Promise<Event> {
  const event = Object.assign(new Event("keydown", { cancelable: true }), { key });
  controls.calendarUrlInput.dispatchEvent(event);
  await settle();
  return event;
}

// Wire the controls once; the listeners stay for every test.
wireCalendarControls();
const signalWiring = [...vi.mocked(wireCardSignals).mock.calls];

beforeEach(() => {
  vi.clearAllMocks();
  controls.calendarUrlInput.value = "";
  controls.calendarStatus.textContent = "";
  controls.calendarAddBtn.disabled = false;
  controls.calendarImportBtn.disabled = false;
  controls.calendarFileInput.files = null;
  controls.calendarLoadBtn.disabled = false;
  bridge.add.mockResolvedValue({ ok: true, entry: FAMILY, upcoming: 7 });
  bridge.import.mockResolvedValue({ ok: true, entry: WASTE, upcoming: 1 });
  bridge.remove.mockResolvedValue(undefined);
  list.removed.mockReturnValue(null);
  Object.assign(state, { screenMode: "test", websiteLoaded: false });
  Object.assign(calendarState, { list: [] });
});

describe("wireCalendarControls", () => {
  it("connects the painted and connected signals of the template view", () => {
    expect(signalWiring).toEqual([["calendar", bridge]]);
  });
});

/**
 * Pick a file in the dialog.
 * @param file what the input holds then
 */
async function pick(file: unknown): Promise<void> {
  controls.calendarFileInput.files = file === null ? null : [file];
  controls.calendarFileInput.value = "C:\\fakepath\\x.ics";
  controls.calendarFileInput.dispatchEvent(new Event("change"));
  await settle();
}

/**
 * What the log was told.
 * @returns all its lines
 */
function logged(): string {
  return JSON.stringify(
    [logger.debug, logger.info, logger.warn, logger.error].map((fn) => vi.mocked(fn).mock.calls),
  );
}

describe("adding an address", () => {
  it("sends it with the listed ids, then saves only the entry and forgets the address", async () => {
    calendarState.list = [WASTE];
    await add(` ${URL_A.replace("https", "webcal")}#top `);
    expect(bridge.add).toHaveBeenCalledWith(URL_A, [WASTE.id]);
    expect(calendarState.list).toEqual([WASTE, FAMILY]);
    expect(list.show).toHaveBeenCalledWith([WASTE, FAMILY]);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(controls.calendarUrlInput.value).toBe("");
    expect(controls.calendarStatus.textContent).toContain("7");
    expect(controls.calendarAddBtn.disabled).toBe(false);
    expect(controls.calendarImportBtn.disabled).toBe(false);
  });

  it("says so when no events are ahead", async () => {
    bridge.add.mockResolvedValue({ ok: true, entry: FAMILY, upcoming: 0 });
    await add(URL_A);
    expect(controls.calendarStatus.textContent).toMatch(/\S/);
    expect(controls.calendarStatus.textContent).not.toContain("0");
  });

  it("refuses text that is no address without asking the main process", async () => {
    for (const text of ["", "calendar.ics", "ftp://a.example/f", "https://u:p@a.example/f"]) {
      controls.calendarStatus.textContent = "";
      await add(text);
      expect(controls.calendarStatus.textContent).not.toBe("");
    }
    expect(controls.calendarUrlInput.focus).toHaveBeenCalledTimes(4);
    expect(bridge.add).not.toHaveBeenCalled();
  });

  it("refuses when the list is full", async () => {
    calendarState.list = Array.from({ length: CALENDAR_MAX }, () => FAMILY);
    await add(URL_A);
    expect(controls.calendarStatus.textContent).toContain(String(CALENDAR_MAX));
    await pick(new File(["x"], "a.ics"));
    expect(bridge.add).not.toHaveBeenCalled();
    expect(bridge.import).not.toHaveBeenCalled();
    // The same file can be picked again once there is room.
    expect(controls.calendarFileInput.value).toBe("");
  });

  it("explains each reason of a refusal and keeps the list and the typed address", async () => {
    const messages = new Set<string>();
    for (const reason of CALENDAR_REJECT_REASONS) {
      bridge.add.mockResolvedValue({ ok: false, reason });
      await add(URL_A);
      messages.add(controls.calendarStatus.textContent);
      expect(controls.calendarUrlInput.value).toBe(URL_A);
    }
    expect(messages.size).toBe(CALENDAR_REJECT_REASONS.length);
    expect(calendarState.list).toEqual([]);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("shows a failed call and logs it without the address", async () => {
    bridge.add.mockRejectedValue(new Error("Error invoking remote method 'calendar:add': Error: boom"));
    await add(URL_A);
    expect(controls.calendarStatus.textContent).toBe("boom");
    expect(controls.calendarUrlInput.value).toBe(URL_A);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logged()).not.toContain("a.example");
    expect(controls.calendarAddBtn.disabled).toBe(false);
  });

  it("refuses an answer it cannot read", async () => {
    bridge.add.mockResolvedValue({ ok: "maybe" });
    await add(URL_A);
    expect(calendarState.list).toEqual([]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("adds with Enter, without loading the card, and one at a time", async () => {
    controls.calendarUrlInput.value = URL_A;
    controls.calendarAddBtn.dispatchEvent(new Event("click"));
    expect(controls.calendarAddBtn.disabled).toBe(true);
    expect(controls.calendarImportBtn.disabled).toBe(true);
    expect(controls.calendarStatus.textContent).toMatch(/\S/);
    const event = await press("Enter");
    expect(event.defaultPrevented).toBe(true);
    expect(bridge.add).toHaveBeenCalledTimes(1);
    controls.calendarUrlInput.value = URL_A;
    await press("Enter");
    expect(bridge.add).toHaveBeenCalledTimes(2);
    expect((await press("a")).defaultPrevented).toBe(false);
    expect(bridge.add).toHaveBeenCalledTimes(2);
  });
});

describe("importing a file", () => {
  it("opens the dialog with the button", () => {
    controls.calendarImportBtn.dispatchEvent(new Event("click"));
    expect(controls.calendarFileInput.click).toHaveBeenCalledTimes(1);
  });

  it("sends the name and the text, and keeps a typed address", async () => {
    controls.calendarUrlInput.value = "https://typed.example/";
    calendarState.list = [FAMILY];
    await pick(new File(["BEGIN:VCALENDAR"], "waste.ics"));
    expect(bridge.import).toHaveBeenCalledWith("waste.ics", "BEGIN:VCALENDAR", [FAMILY.id]);
    expect(calendarState.list).toEqual([FAMILY, WASTE]);
    expect(controls.calendarUrlInput.value).toBe("https://typed.example/");
    // So that the same file can be picked again.
    expect(controls.calendarFileInput.value).toBe("");
    expect(logged()).not.toContain("waste.ics");
  });

  it("does nothing when the dialog was cancelled", async () => {
    await pick(null);
    await pick(undefined);
    expect(bridge.import).not.toHaveBeenCalled();
    expect(controls.calendarStatus.textContent).toBe("");
  });

  it("says why a file cannot be read", async () => {
    await pick({ name: "a.ics", size: CALENDAR_FILE_MAX_BYTES + 1, arrayBuffer: vi.fn() });
    expect(controls.calendarStatus.textContent).toMatch(/\S/);
    expect(bridge.import).not.toHaveBeenCalled();
  });
});

describe("a changed list while the card is on the display", () => {
  beforeEach(() => {
    Object.assign(state, { screenMode: "calendar", websiteLoaded: true });
  });

  it("restarts the card and says again what was added", async () => {
    vi.mocked(startTemplateCard).mockImplementationOnce(async (spec) => {
      spec.setStatus("");
      return null;
    });
    await add(URL_A);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    expect(controls.calendarStatus.textContent).toContain("7");
  });

  it("keeps the reason when the start failed", async () => {
    vi.mocked(startTemplateCard).mockImplementationOnce(async (spec) => {
      spec.setStatus("no page");
      return "no page";
    });
    await add(URL_A);
    expect(controls.calendarStatus.textContent).toBe("no page");
  });

  it("leaves the display alone when the card is not running", async () => {
    Object.assign(state, { screenMode: "calendar", websiteLoaded: false });
    await add(URL_A);
    Object.assign(state, { screenMode: "weather", websiteLoaded: true });
    await add(URL_A);
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(removeStoredSecret).not.toHaveBeenCalled();
  });
});

/**
 * Click a remove button.
 * @param id the calendar the click resolves to
 */
async function clickRemove(id: string | null): Promise<void> {
  list.removed.mockReturnValue(id);
  controls.calendarListEl.dispatchEvent(new Event("click"));
  await settle();
}

describe("removing a calendar", () => {
  it("saves the list without it, then deletes what is stored", async () => {
    calendarState.list = [FAMILY, WASTE];
    bridge.remove.mockImplementationOnce(async () => {
      expect(saveSettings).toHaveBeenCalledTimes(1);
    });
    await clickRemove(FAMILY.id);
    expect(calendarState.list).toEqual([WASTE]);
    expect(list.show).toHaveBeenCalledWith([WASTE]);
    expect(bridge.remove).toHaveBeenCalledWith(FAMILY.id);
    expect(controls.calendarStatus.textContent).toBe("");
  });

  it("ignores a click that is no remove button", async () => {
    await clickRemove(null);
    expect(saveSettings).not.toHaveBeenCalled();
    expect(bridge.remove).not.toHaveBeenCalled();
  });

  it("says when the stored calendar could not be deleted", async () => {
    calendarState.list = [FAMILY];
    bridge.remove.mockRejectedValue(new Error("busy"));
    await clickRemove(FAMILY.id);
    expect(calendarState.list).toEqual([]);
    expect(controls.calendarStatus.textContent).toBe("busy");
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("restarts a running card with the rest, and takes it off with the last one", async () => {
    calendarState.list = [FAMILY, WASTE];
    Object.assign(state, { screenMode: "calendar", websiteLoaded: true });
    await clickRemove(FAMILY.id);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    expect(removeStoredSecret).not.toHaveBeenCalled();
    await clickRemove(WASTE.id);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    const spec = vi.mocked(removeStoredSecret).mock.calls[0]![0];
    await spec.clear();
    expect(bridge.stop).toHaveBeenCalledTimes(1);
    await expect(spec.refresh()).resolves.toBeUndefined();
    spec.setStatus("x");
    expect(controls.calendarStatus.textContent).toBe("x");
  });
});

describe("loading the card", () => {
  it("starts the template with the list and the picked colours", async () => {
    calendarState.list = [FAMILY, WASTE];
    await loadCalendar();
    const spec = lastSpec();
    expect(spec).toMatchObject({ mode: "calendar", bridge, loadButton: controls.calendarLoadBtn });
    await spec.start();
    expect(bridge.start).toHaveBeenCalledWith([FAMILY, WASTE], 10, 40, "light");
    expect(spec.keepLoadButtonDisabled?.()).toBe(false);
    calendarState.list = [];
    expect(spec.keepLoadButtonDisabled?.()).toBe(true);
  });

  it("starts by itself and on submit only when calendars are saved", async () => {
    await autoLoadCalendar();
    const event = new Event("submit", { cancelable: true });
    controls.calendarForm.dispatchEvent(event);
    await settle();
    expect(event.defaultPrevented).toBe(true);
    expect(startTemplateCard).not.toHaveBeenCalled();
    calendarState.list = [FAMILY];
    await autoLoadCalendar();
    controls.calendarForm.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(startTemplateCard).toHaveBeenCalledTimes(2);
  });
});

describe("the colours", () => {
  it("previews while dragging and recolours the card on release", () => {
    controls.calendarHueRange.dispatchEvent(new Event("input"));
    expect(form.swatch).toHaveBeenCalledTimes(1);
    expect(bridge.setStyle).not.toHaveBeenCalled();
    controls.calendarHueRange.dispatchEvent(new Event("change"));
    expect(bridge.setStyle).toHaveBeenCalledWith(10, 40, "light");
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("does the same for the secondary colour", () => {
    controls.calendarHue2Range.dispatchEvent(new Event("input"));
    expect(form.swatch).toHaveBeenCalledTimes(1);
    expect(bridge.setStyle).not.toHaveBeenCalled();
    controls.calendarHue2Range.dispatchEvent(new Event("change"));
    expect(bridge.setStyle).toHaveBeenCalledWith(10, 40, "light");
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("recolours the card when the theme changes", () => {
    controls.calendarThemeSelect.dispatchEvent(new Event("change"));
    expect(form.swatch).toHaveBeenCalledTimes(1);
    expect(bridge.setStyle).toHaveBeenCalledWith(10, 40, "light");
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });
});

describe("the colour of the app", () => {
  it("ticking or clearing the box shows the matching colour and recolours the card", () => {
    controls.calendarAppColorsCheckbox.dispatchEvent(new Event("change"));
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
