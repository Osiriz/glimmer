import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const button = { hidden: true, disabled: false, textContent: "" };
  return {
    checkbox: Object.assign(new EventTarget(), { checked: true }),
    openBtn: Object.assign(new EventTarget(), button),
    openDialogBtn: Object.assign(new EventTarget(), button),
    checkBtn: Object.assign(new EventTarget(), button),
    status: { textContent: "" },
    settingsStatus: { textContent: "" },
    updates: {
      status: vi.fn(),
      setAutomatic: vi.fn(),
      check: vi.fn(),
      openRelease: vi.fn(),
      onAvailable: vi.fn(),
    },
    logger: { warn: vi.fn(), error: vi.fn() },
  };
});

vi.mock("../elements", () => ({
  updates: h.updates,
  logger: h.logger,
  updateCheckbox: h.checkbox,
  updateOpenBtn: h.openBtn,
  updateOpenDialogBtn: h.openDialogBtn,
  updateCheckBtn: h.checkBtn,
  updateCheckStatus: h.status,
  settingsStatus: h.settingsStatus,
}));

import { t } from "../../shared/i18n/translate";
import { wireUpdateCheck } from "./updateCheck";

/**
 * Let the pending promises of the wiring settle.
 * @returns a promise that resolves after the current tasks
 */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

// The controls live for the whole file, so the wiring runs once.
h.updates.status.mockResolvedValue({ automatic: false, available: null });
wireUpdateCheck();
const available = h.updates.onAvailable.mock.calls[0]![0] as () => void;
await settle();
const shownAtStart = h.checkbox.checked;

beforeEach(() => {
  vi.clearAllMocks();
  h.checkbox.checked = true;
  for (const button of [h.openBtn, h.openDialogBtn, h.checkBtn]) {
    Object.assign(button, { hidden: true, disabled: false, textContent: "" });
  }
  h.status.textContent = "";
  h.updates.status.mockResolvedValue({ automatic: true, available: null });
  h.updates.setAutomatic.mockResolvedValue(undefined);
  h.updates.check.mockResolvedValue("current");
  h.updates.openRelease.mockResolvedValue(undefined);
});

describe("a newer version", () => {
  it("shows the saved choice at the start", () => {
    expect(shownAtStart).toBe(false);
  });

  it("shows both buttons with the version when the main process found one", async () => {
    h.updates.status.mockResolvedValue({ automatic: true, available: "1.2.3" });
    available();
    await settle();
    for (const button of [h.openBtn, h.openDialogBtn]) {
      expect(button.hidden).toBe(false);
      expect(button.textContent).toContain("1.2.3");
    }
  });

  it("hides the buttons again when there is no newer version any more", async () => {
    for (const button of [h.openBtn, h.openDialogBtn]) button.hidden = false;
    available();
    await settle();
    for (const button of [h.openBtn, h.openDialogBtn]) {
      expect(button.hidden).toBe(true);
      expect(button.textContent).toBe("");
    }
  });

  it("opens the release page from either button", async () => {
    h.openBtn.dispatchEvent(new Event("click"));
    h.openDialogBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(h.updates.openRelease).toHaveBeenCalledTimes(2);
    expect(h.logger.error).not.toHaveBeenCalled();
  });

  it("logs a page that could not be opened", async () => {
    h.updates.openRelease.mockRejectedValue(new Error("no browser"));
    h.openBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(h.logger.error).toHaveBeenCalledWith(expect.stringContaining("no browser"));
  });

  it.each([[{ automatic: "yes" }], [{ automatic: true, available: "<b>" }]])(
    "shows nothing and logs for the invalid answer %j",
    async (answer) => {
      h.updates.status.mockResolvedValue(answer);
      available();
      await settle();
      expect(h.openBtn.hidden).toBe(true);
      expect(h.logger.warn).toHaveBeenCalledWith(expect.stringMatching(/\S/));
    },
  );
});

describe("the on/off box", () => {
  it("saves the choice, and takes back an earlier problem", async () => {
    h.settingsStatus.textContent = t("settings.saveFailed");
    h.checkbox.checked = false;
    h.updates.status.mockResolvedValue({ automatic: false, available: null });
    h.checkbox.dispatchEvent(new Event("change"));
    await settle();
    expect(h.updates.setAutomatic).toHaveBeenCalledWith(false);
    expect(h.checkbox.checked).toBe(false);
    expect(h.settingsStatus.textContent).toBe("");
  });

  it("shows what is really saved when saving failed", async () => {
    h.checkbox.checked = false;
    h.updates.setAutomatic.mockRejectedValue(new Error("disk"));
    h.checkbox.dispatchEvent(new Event("change"));
    await settle();
    expect(h.logger.error).toHaveBeenCalledWith(expect.stringContaining("disk"));
    expect(h.checkbox.checked).toBe(true);
    expect(h.settingsStatus.textContent).toBe(t("settings.saveFailed"));
  });
});

describe("Check now", () => {
  it("locks the button while the check runs", async () => {
    const finish: ((result: string) => void)[] = [];
    h.updates.check.mockReturnValue(new Promise((resolve) => finish.push(resolve)));
    h.checkBtn.dispatchEvent(new Event("click"));
    expect(h.checkBtn.disabled).toBe(true);
    expect(h.status.textContent).toBe(t("update.checking"));
    finish[0]!("current");
    await settle();
    expect(h.checkBtn.disabled).toBe(false);
    expect(h.status.textContent).toBe(t("update.current"));
  });

  it("leaves a newer version to its button", async () => {
    h.updates.check.mockResolvedValue("available");
    h.updates.status.mockResolvedValue({ automatic: true, available: "1.2.3" });
    h.checkBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(h.status.textContent).toBe("");
    expect(h.openDialogBtn.hidden).toBe(false);
  });

  it.each([
    ["the check got no answer", () => Promise.resolve("failed"), 0],
    ["the main process refused", () => Promise.reject(new Error("no")), 1],
    ["the result is unknown", () => Promise.resolve("maybe"), 1],
  ])("says that it failed when %s", async (_name, answer, warnings) => {
    h.updates.check.mockImplementation(answer);
    h.checkBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(h.status.textContent).toBe(t("update.failed"));
    expect(h.logger.warn).toHaveBeenCalledTimes(warnings);
    expect(h.checkBtn.disabled).toBe(false);
  });
});
