import { beforeEach, describe, expect, it, vi } from "vitest";

const { app } = vi.hoisted(() => ({
  // The colours of the app: what the window shows, and who asked to hear about changes.
  app: {
    style: { primary: 150, secondary: 60 },
    listeners: [] as Array<(style: { primary: number; secondary: number }, isCycleStep: boolean) => void>,
  },
}));

vi.mock("../../renderer/settings", () => ({ saveSettings: vi.fn() }));
vi.mock("../../renderer/appThemeForm", () => ({
  readAppStyle: () => app.style,
  onAppStyleChange: (listener: (typeof app.listeners)[number]) => void app.listeners.push(listener),
}));

import { saveSettings } from "../../renderer/settings";
import type { CardStyle } from "../../shared/appearance/cardStyle";
import { wireCardColors } from "./cardColorsWiring";

const STYLE: CardStyle = { hue: 10, hue2: 40, theme: "light" };
const CHANGED = { primary: 1, secondary: 2 };

const controls = {
  hueRange: Object.assign(new EventTarget(), { value: "", disabled: false }),
  hue2Range: Object.assign(new EventTarget(), { value: "", disabled: false }),
  themeSelect: Object.assign(new EventTarget(), { value: "" }),
  appColorsCheckbox: Object.assign(new EventTarget(), { checked: false }),
  swatch: { style: { background: "" } },
  swatch2: { style: { background: "" } },
};
const colors = {
  controls,
  shown: () => STYLE,
  saved: () => STYLE,
  followsApp: vi.fn(() => false),
  paint: vi.fn(),
  sync: vi.fn(),
  show: vi.fn(),
};
const bridge = { setStyle: vi.fn() };

// Wire the controls once; the listeners stay for every test.
wireCardColors(colors, bridge);

/**
 * What a change did.
 * @returns how often the swatches were painted, the card recoloured and the settings saved
 */
function done() {
  return {
    painted: colors.paint.mock.calls.length,
    sent: bridge.setStyle.mock.calls,
    saved: vi.mocked(saveSettings).mock.calls.length,
  };
}

const SENT = [[10, 40, "light"]];

beforeEach(() => {
  vi.clearAllMocks();
  colors.followsApp.mockReturnValue(false);
});

describe("the sliders and the theme", () => {
  it.each(["hueRange", "hue2Range"] as const)(
    "%s previews while dragging and recolours on release",
    (name) => {
      controls[name].dispatchEvent(new Event("input"));
      expect(done()).toEqual({ painted: 1, sent: [], saved: 0 });
      controls[name].dispatchEvent(new Event("change"));
      expect(done()).toEqual({ painted: 1, sent: SENT, saved: 1 });
    },
  );

  it("a new theme paints the swatches and recolours the card", () => {
    controls.themeSelect.dispatchEvent(new Event("change"));
    expect(done()).toEqual({ painted: 1, sent: SENT, saved: 1 });
  });
});

describe("the colours of the app", () => {
  it("the box shows the matching colours before the card gets them", () => {
    controls.appColorsCheckbox.dispatchEvent(new Event("change"));
    expect(colors.sync).toHaveBeenCalledExactlyOnceWith(app.style);
    expect(colors.sync.mock.invocationCallOrder[0]).toBeLessThan(
      bridge.setStyle.mock.invocationCallOrder[0] ?? 0,
    );
    expect(done()).toEqual({ painted: 0, sent: SENT, saved: 1 });
  });

  it("a change is followed and saved while the box is ticked", () => {
    colors.followsApp.mockReturnValue(true);
    for (const listener of app.listeners) listener(CHANGED, false);
    expect(colors.sync).toHaveBeenCalledExactlyOnceWith(CHANGED);
    expect(done()).toEqual({ painted: 0, sent: SENT, saved: 1 });
  });

  it("a step of the colour cycle recolours the card without saving", () => {
    colors.followsApp.mockReturnValue(true);
    for (const listener of app.listeners) listener(CHANGED, true);
    expect(colors.sync).toHaveBeenCalledExactlyOnceWith(CHANGED);
    expect(done()).toEqual({ painted: 0, sent: SENT, saved: 0 });
  });

  it("a change is ignored while the box is cleared", () => {
    for (const listener of app.listeners) listener(CHANGED, false);
    expect(colors.sync).not.toHaveBeenCalled();
    expect(done()).toEqual({ painted: 0, sent: [], saved: 0 });
  });
});
