import { beforeEach, describe, expect, it, vi } from "vitest";

const { electron, tray, menu } = vi.hoisted(() => ({
  tray: { setToolTip: vi.fn(), setContextMenu: vi.fn() },
  menu: { template: [] as Array<Record<string, unknown>> },
  electron: {
    app: { quit: vi.fn() },
    ipcMain: { on: vi.fn() },
    Menu: { buildFromTemplate: vi.fn() },
    nativeImage: { createFromPath: vi.fn((path: string) => ({ path })) },
    Tray: vi.fn(),
  },
}));

vi.mock("electron", () => electron);
vi.mock("./autostart", () => ({ isAutostartEnabled: vi.fn(() => false), setAutostart: vi.fn() }));

import { isAutostartEnabled, setAutostart } from "./autostart";
import { TrayController } from "./trayController";
import { screenModeTitle } from "../shared/settings";
import { t } from "../shared/i18n/translate";
import type { WindowController } from "./windowController";

const windows = {
  send: vi.fn(),
  show: vi.fn(),
  markQuitting: vi.fn(),
};
let authorized = true;

/**
 * Create the controller and set the tray up.
 * @returns the controller and the "tray:modes" listener
 */
function setup() {
  const controller = new TrayController(windows as unknown as WindowController, () => authorized);
  controller.setup();
  const listener = electron.ipcMain.on.mock.calls[0]![1] as (event: unknown, ...args: unknown[]) => void;
  return { controller, listener };
}

/**
 * The menu entry with a label.
 * @param label the entry's label
 * @returns the entry
 */
function entry(label: string) {
  return menu.template.find((item) => item["label"] === label) as {
    click: (item?: unknown) => void;
    checked?: boolean;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  authorized = true;
  menu.template = [];
  electron.Menu.buildFromTemplate.mockImplementation((template: Array<Record<string, unknown>>) => {
    menu.template = template;
    return { built: template };
  });
  electron.Tray.mockImplementation(function (this: object) {
    Object.assign(this, tray);
  });
});

describe("setup", () => {
  it("creates the tray with the app icon and name", () => {
    setup();
    expect(electron.nativeImage.createFromPath).toHaveBeenCalledTimes(1);
    expect(tray.setToolTip).toHaveBeenCalledTimes(1);
    expect(tray.setContextMenu).toHaveBeenCalledTimes(1);
  });

  it("offers window, autostart and quit, but no modes before the first report", () => {
    setup();
    expect(menu.template.filter((item) => item["type"] === "radio")).toHaveLength(0);
    expect(entry(t("tray.showWindow"))).toBeDefined();
  });
});

describe("refresh", () => {
  it("builds the menu again, keeping the reported modes", () => {
    const { controller, listener } = setup();
    listener({}, ["clock"], "clock", []);
    tray.setContextMenu.mockClear();
    controller.refresh();
    expect(tray.setContextMenu).toHaveBeenCalledTimes(1);
    expect(menu.template.filter((item) => item["type"] === "radio")).toHaveLength(1);
  });

  it("does nothing before the tray exists", () => {
    new TrayController(windows as unknown as WindowController, () => authorized).refresh();
    expect(tray.setContextMenu).not.toHaveBeenCalled();
  });
});

describe("showUpdate", () => {
  it("offers the version at the top of the menu and opens its page", () => {
    const { controller, listener } = setup();
    const open = vi.fn();
    controller.showUpdate("1.2.3", open);
    // At once, not only with the next report.
    expect(menu.template[0]?.["label"]).toContain("1.2.3");
    listener({}, ["clock"], "clock", []);
    const first = menu.template[0] as { label: string; click: () => void };
    expect(first.label).toContain("1.2.3");
    expect(menu.template[1]).toEqual({ type: "separator" });
    first.click();
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe("the menu entries", () => {
  it("shows the window", () => {
    setup();
    entry(t("tray.showWindow")).click();
    expect(windows.show).toHaveBeenCalledTimes(1);
  });

  it("reflects and changes the autostart setting", () => {
    vi.mocked(isAutostartEnabled).mockReturnValue(true);
    setup();
    expect(entry(t("tray.autostart")).checked).toBe(true);
    entry(t("tray.autostart")).click({ checked: false });
    expect(setAutostart).toHaveBeenCalledWith(false);
  });

  it("quits for real", () => {
    setup();
    entry(t("tray.quit")).click();
    expect(windows.markQuitting).toHaveBeenCalledTimes(1);
    expect(electron.app.quit).toHaveBeenCalledTimes(1);
  });
});

describe("tray:modes", () => {
  it("rebuilds the menu with the reported modes", () => {
    const { listener } = setup();
    listener({}, ["test", "gallery"], "gallery", []);
    const radios = menu.template.filter((item) => item["type"] === "radio");
    expect(radios).toHaveLength(2);
    expect(radios.find((item) => item["checked"] === true)?.["label"]).toBe(screenModeTitle("gallery", []));
    expect(tray.setContextMenu).toHaveBeenCalledTimes(2);
  });

  it("asks the renderer to switch when the user picks a mode", () => {
    const { listener } = setup();
    listener({}, ["test", "gallery"], "test", []);
    const radio = menu.template.find(
      (item) => item["label"] !== undefined && item["type"] === "radio" && item["checked"] === false,
    )!;
    (radio["click"] as () => void)();
    expect(windows.send).toHaveBeenCalledWith("tray:selectMode", "gallery");
  });

  it("ignores an unauthorized sender", () => {
    authorized = false;
    const { listener } = setup();
    listener({}, ["test"], "test", []);
    expect(tray.setContextMenu).toHaveBeenCalledTimes(1);
  });

  it("ignores malformed reports", () => {
    const { listener } = setup();
    listener({}, ["bogus"], "test", []);
    listener({}, ["test"]);
    expect(tray.setContextMenu).toHaveBeenCalledTimes(1);
  });
});

describe("menu structure and channel", () => {
  it("listens on the tray:modes channel", () => {
    setup();
    expect(electron.ipcMain.on.mock.calls[0]![0]).toBe("tray:modes");
  });

  it("is window, separator, autostart checkbox, separator, quit before the first report", () => {
    setup();
    expect(menu.template.map((item) => item["type"] ?? "normal")).toEqual([
      "normal",
      "separator",
      "checkbox",
      "separator",
      "normal",
    ]);
  });

  it("puts the reported modes in front of the fixed entries", () => {
    const { listener } = setup();
    listener({}, ["test", "gallery"], "test", []);
    expect(menu.template.map((item) => item["type"] ?? "normal")).toEqual([
      "radio",
      "radio",
      "separator",
      "normal",
      "separator",
      "checkbox",
      "separator",
      "normal",
    ]);
  });
});
