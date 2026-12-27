import { beforeEach, expect, it, vi } from "vitest";

const { bridge } = vi.hoisted(() => ({ bridge: { start: vi.fn() } }));

vi.mock("./bridge", () => ({ discord: bridge }));
vi.mock("./elements", () => ({ discordSection: { hidden: false } }));
vi.mock("../../../sourcekit/options/cardFormActions", () => ({ cardFormActions: vi.fn(() => "actions") }));

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { discordCardForm } from "./form";
import { discordActions } from "./options";

const spec = vi.mocked(cardFormActions<"discordGuildId" | "discordChannelId">).mock.calls[0]![0];
const COLORS = { primary: 11, secondary: 22 };
const GUILD = "123456789012345678";

beforeEach(() => vi.clearAllMocks());

it("belongs to the form and the bridge of Discord, needs the token and shows what is picked", () => {
  expect(discordActions).toBe("actions");
  expect(spec).toMatchObject({
    mode: "discord",
    bridge,
    secret: { store: bridge, required: true },
    content: { keys: ["discordGuildId", "discordChannelId"], empty: "discord.pickServerFirst" },
  });
  expect(spec.form).toBe(discordCardForm);
  expect(spec.secret!.status.safeParse({ hasKey: true, encryptionAvailable: true }).success).toBe(true);
});

it("starts the card with the picked server and channel", async () => {
  await spec.start({ discordGuildId: GUILD, discordChannelId: "" }, COLORS)!();
  expect(bridge.start).toHaveBeenCalledWith(GUILD, "");
});

it("starts nothing without a server", () => {
  expect(spec.start({ discordGuildId: "", discordChannelId: "" }, COLORS)).toBeNull();
});
