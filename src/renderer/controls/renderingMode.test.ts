import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  checkbox: Object.assign(new EventTarget(), { checked: false }),
  restartRow: { hidden: true },
  restartBtn: new EventTarget(),
  settingsStatus: { textContent: "" },
  appInfo: {
    getRendering: vi.fn(),
    setSoftwareRendering: vi.fn(),
    restart: vi.fn(),
  },
  logger: { warn: vi.fn(), error: vi.fn() },
}));

vi.mock("../elements", () => ({
  appInfo: h.appInfo,
  logger: h.logger,
  softwareRenderingCheckbox: h.checkbox,
  softwareRenderingRestartRow: h.restartRow,
  softwareRenderingRestartBtn: h.restartBtn,
  settingsStatus: h.settingsStatus,
}));

import { t } from "../../shared/i18n/translate";
import { wireRenderingMode } from "./renderingMode";

/**
 * Let the pending promises of the wiring settle.
 * @returns a promise that resolves after the current tasks
 */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.clearAllMocks();
  h.checkbox.checked = false;
  h.restartRow.hidden = true;
  h.appInfo.getRendering.mockResolvedValue({ saved: false, running: false });
  h.appInfo.setSoftwareRendering.mockResolvedValue(undefined);
  h.appInfo.restart.mockResolvedValue(undefined);
});

// The controls live for the whole file, so the wiring runs once.
wireRenderingMode();

describe("renderingMode", () => {
  it("shows the saved choice without a restart button when it matches the running one", async () => {
    h.appInfo.getRendering.mockResolvedValue({ saved: true, running: true });
    h.checkbox.dispatchEvent(new Event("change"));
    await settle();
    expect(h.checkbox.checked).toBe(true);
    expect(h.restartRow.hidden).toBe(true);
  });

  it("saves a changed choice and offers the restart", async () => {
    h.checkbox.checked = true;
    h.appInfo.getRendering.mockResolvedValue({ saved: true, running: false });
    h.checkbox.dispatchEvent(new Event("change"));
    await settle();
    expect(h.appInfo.setSoftwareRendering).toHaveBeenCalledWith(true);
    expect(h.restartRow.hidden).toBe(false);
  });

  it("shows what is really saved when saving failed", async () => {
    h.checkbox.checked = true;
    h.appInfo.setSoftwareRendering.mockRejectedValue(new Error("The choice could not be saved."));
    h.appInfo.getRendering.mockResolvedValue({ saved: false, running: false });
    h.checkbox.dispatchEvent(new Event("change"));
    await settle();
    expect(h.logger.error).toHaveBeenCalledTimes(1);
    expect(h.logger.error).toHaveBeenCalledWith(expect.stringMatching(/\S/));
    expect(h.checkbox.checked).toBe(false);
    expect(h.restartRow.hidden).toBe(true);
    expect(h.settingsStatus.textContent).toBe(t("settings.saveFailed"));
    h.appInfo.setSoftwareRendering.mockResolvedValue(undefined);
    h.checkbox.dispatchEvent(new Event("change"));
    await settle();
    expect(h.settingsStatus.textContent).toBe("");
  });

  it("leaves the box alone and logs when the answer is not valid", async () => {
    h.checkbox.checked = true;
    h.appInfo.getRendering.mockResolvedValue({ saved: "yes" });
    h.checkbox.dispatchEvent(new Event("change"));
    await settle();
    expect(h.logger.warn).toHaveBeenCalledTimes(1);
    expect(h.logger.warn).toHaveBeenCalledWith(expect.stringMatching(/\S/));
    expect(h.checkbox.checked).toBe(true);
  });

  it("logs when the status cannot be read", async () => {
    h.appInfo.getRendering.mockRejectedValue(new Error("gone"));
    h.checkbox.dispatchEvent(new Event("change"));
    await settle();
    expect(h.logger.warn).toHaveBeenCalledTimes(1);
    expect(h.logger.warn).toHaveBeenCalledWith(expect.stringMatching(/\S/));
  });

  it("restarts the app from the button", async () => {
    h.restartBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(h.appInfo.restart).toHaveBeenCalledTimes(1);
  });

  it("logs a restart that failed", async () => {
    h.appInfo.restart.mockRejectedValue(new Error("no"));
    h.restartBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(h.logger.error).toHaveBeenCalledTimes(1);
    expect(h.logger.error).toHaveBeenCalledWith(expect.stringMatching(/\S/));
  });
});
