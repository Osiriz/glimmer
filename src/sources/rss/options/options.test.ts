import { beforeEach, expect, it, vi } from "vitest";

const { bridge } = vi.hoisted(() => ({
  bridge: { start: vi.fn(), setStyle: vi.fn(), setPageSeconds: vi.fn() },
}));

vi.mock("./bridge", () => ({ rss: bridge }));
vi.mock("./elements", () => ({ rssSection: { hidden: false } }));
vi.mock("../../../sourcekit/options/cardFormActions", () => ({ cardFormActions: vi.fn(() => "actions") }));

import { DEFAULT_SETTINGS } from "../../../shared/settings";
import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import type { RssSettings } from "../settings";
import { rssCardForm } from "./form";
import { rssActions } from "./options";

const spec = vi.mocked(cardFormActions<keyof RssSettings>).mock.calls[0]![0];
const COLORS = { primary: 11, secondary: 22 };
const FEEDS = ["https://a.example/feed"];

beforeEach(() => vi.clearAllMocks());

it("belongs to the form and the bridge of RSS, is made of the feeds and keeps no secret", () => {
  expect(rssActions).toBe("actions");
  expect(spec).toMatchObject({ mode: "rss", bridge, content: { keys: ["rssFeeds"] } });
  expect(spec.form).toBe(rssCardForm);
  expect(spec.secret).toBeUndefined();
});

it("starts and recolours the card with the colours it shows and the saved settings", async () => {
  const saved = { ...DEFAULT_SETTINGS, rssFeeds: FEEDS, rssTheme: "light", rssPageSeconds: 60 } as const;
  await spec.start(saved, COLORS)!();
  expect(bridge.start).toHaveBeenCalledWith(FEEDS, 11, 22, "light", 60);
  spec.look!.restyle(COLORS, saved);
  expect(bridge.setStyle).toHaveBeenCalledWith(11, 22, "light");
});

it("starts nothing without a feed", () => {
  expect(spec.start({ ...DEFAULT_SETTINGS, rssFeeds: [] }, COLORS)).toBeNull();
});

it("tells the running card a new time per page, and nothing else", () => {
  spec.apply!({ rssTheme: "light" });
  expect(bridge.setPageSeconds).not.toHaveBeenCalled();
  spec.apply!({ rssPageSeconds: 100 });
  expect(bridge.setPageSeconds).toHaveBeenCalledWith(100);
});
