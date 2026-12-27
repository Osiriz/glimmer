import { beforeEach, expect, it, vi } from "vitest";

const { urlInput } = vi.hoisted(() => ({ urlInput: { value: "" } }));

vi.mock("./elements", () => ({ websiteUrlInput: urlInput, logger: { info: vi.fn() } }));
vi.mock("./website", () => ({ loadWebsiteUrl: vi.fn(), parseWebsiteUrl: vi.fn() }));
vi.mock("./templateSources", () => ({
  TEMPLATE_SOURCES: { steam: { autoLoad: vi.fn() }, weather: { autoLoad: vi.fn() } },
}));

import { startSavedContent } from "./savedContent";
import { state } from "./state";
import { TEMPLATE_SOURCES } from "./templateSources";
import { loadWebsiteUrl, parseWebsiteUrl } from "./website";

const URL_SAVED = new URL("https://example.org");

beforeEach(() => {
  vi.resetAllMocks();
  Object.assign(state, { screenMode: "website", activeView: null });
  urlInput.value = URL_SAVED.href;
  vi.mocked(parseWebsiteUrl).mockReturnValue(URL_SAVED);
});

it.each([
  ["steam", "weather"],
  ["weather", "steam"],
] as const)("starts the %s card and no other", async (mode, other) => {
  state.screenMode = mode;
  await startSavedContent();
  expect(TEMPLATE_SOURCES[mode].autoLoad).toHaveBeenCalledTimes(1);
  expect(TEMPLATE_SOURCES[other].autoLoad).not.toHaveBeenCalled();
  expect(loadWebsiteUrl).not.toHaveBeenCalled();
});

it("does not start a card or a website again that is open already", async () => {
  state.activeView = "website";
  await startSavedContent();
  Object.assign(state, { screenMode: "steam", activeView: "steam" });
  await startSavedContent();
  expect(loadWebsiteUrl).not.toHaveBeenCalled();
  expect(TEMPLATE_SOURCES.steam.autoLoad).not.toHaveBeenCalled();
});

it("loads the saved website", async () => {
  await startSavedContent();
  expect(loadWebsiteUrl).toHaveBeenCalledWith(URL_SAVED);
});

it("does not load a website without an address or with an invalid one", async () => {
  urlInput.value = "   ";
  await startSavedContent();
  expect(parseWebsiteUrl).not.toHaveBeenCalled();
  urlInput.value = "nonsense";
  vi.mocked(parseWebsiteUrl).mockReturnValue(null);
  await startSavedContent();
  expect(loadWebsiteUrl).not.toHaveBeenCalled();
});

it("has nothing to start for the gallery", async () => {
  state.screenMode = "gallery";
  await expect(startSavedContent()).resolves.toBeUndefined();
  expect(loadWebsiteUrl).not.toHaveBeenCalled();
});
