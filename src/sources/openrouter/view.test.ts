import { describe, expect, it } from "vitest";
import { DAY_MS } from "./model";
import type { UsageCard } from "./model";
import { buildRoundUsageView, buildUsageView } from "./view";
import { modelDisplayName } from "./format";
import { digitGroups } from "../../testUtils";
import { arcPath } from "../../sourcekit/roundShapes";

const TODAY = Date.UTC(2026, 11, 11);

/**
 * A usage card; every field can be replaced.
 * @param overrides the fields to change
 * @returns the card
 */
function card(overrides: Partial<UsageCard> = {}): UsageCard {
  return {
    kind: "usage",
    stale: false,
    monthMs: Date.UTC(2026, 11, 1),
    cost: 14.82,
    today: 1.24,
    budget: 25,
    balance: 18.2,
    requests: 1284,
    tokensIn: 14_200_000,
    tokensOut: 4_200_000,
    days: [0.5, 1, 0.2, 2, 3.1, 1.5, 1.24].map((cost, index) => ({
      dayMs: TODAY - (6 - index) * DAY_MS,
      cost,
    })),
    models: [
      { model: "anthropic/claude-3.5-sonnet", tokens: 9_200_000, cost: 7.4 },
      { model: "openai/gpt-4o", tokens: 5_100_000, cost: 4.85 },
    ],
    ...overrides,
  };
}

describe("buildRoundUsageView", () => {
  it("builds the budget arc, seven day bars, headline values, and positive balance", () => {
    const round = buildRoundUsageView(buildUsageView(card()));
    expect(round.costText).toBe("$14.82");
    expect(round.percentLine).toBe("59% of $25");
    expect(round.tokensText).toContain("tokens");
    expect(round.balanceText).toBe("$18.20 left");
    expect(round.strokes[0]?.d).toContain("A224 224");
    expect(round.strokes[0]?.color).toBe("#ffffff24");
    expect(round.bars[4]?.color).toBe("var(--lime)");
    expect(round.bars).toHaveLength(7);
    expect(round.bars.map((bar) => bar.x)).toEqual([122, 157, 192, 227, 262, 297, 332]);
    expect(round.bars[4]?.height).toBe(56);
    expect(round.bars[0]?.height).toBe(9);
  });

  it("omits the budget arc and percent without a budget", () => {
    const round = buildRoundUsageView(buildUsageView(card({ budget: null })));
    expect(round.percentLine).toBe("");
    expect(round.strokes).toEqual([]);
    expect(round.bars).toHaveLength(7);
  });

  it("draws zero-height bars when none of the seven days had spend", () => {
    const days = card().days.map((day) => ({ ...day, cost: 0 }));
    const round = buildRoundUsageView(buildUsageView(card({ days })));
    expect(round.bars.every((bar) => bar.height === 0)).toBe(true);
  });

  it("keeps a budget track without a lit arc at zero spend and preserves an unknown balance", () => {
    const round = buildRoundUsageView(buildUsageView(card({ cost: 0, balance: null })));
    expect(round.strokes).toHaveLength(1);
    expect(round.strokes[0]?.width).toBe(20);
    expect(round.balanceText).toBe("");
    expect(round.balanceVisible).toBe(false);
  });

  it("fills the arc and emphasizes over-budget, stale, and negative-balance states", () => {
    const over = buildRoundUsageView(buildUsageView(card({ cost: 30, balance: -3.2 })));
    expect(over.overBudget).toBe(true);
    expect(over.strokes[1]?.color).toBe("var(--round-over)");
    expect(over.balanceText).toBe("$3.20 due");
    expect(over.balanceVisible).toBe(true);
    const stale = buildRoundUsageView(buildUsageView(card({ stale: true })));
    expect(stale.stale).toBe(true);
    expect(stale.strokes[1]?.color).toBe("var(--amber)");
  });
});

describe("buildUsageView", () => {
  it("carries the figures of the card as numbers the page can write", () => {
    const view = buildUsageView(card());
    expect(digitGroups(view.costText)).toEqual(["14", "82"]);
    expect(digitGroups(view.todayText)).toEqual(["1", "24"]);
    expect(digitGroups(view.requestsText)).toEqual(["1", "284"]);
    expect(view.yearText).toBe("2026");
    expect(view.monthText).not.toBe("");
    expect(digitGroups(view.tokensText)).toEqual(["18", "4"]);
    expect(digitGroups(view.tokensInText)).toEqual(["14", "2"]);
    expect(digitGroups(view.tokensOutText)).toEqual(["4", "2"]);
    expect(view.stale).toBe(false);
  });

  it("measures the costs against the budget", () => {
    const view = buildUsageView(card());
    expect(view.hasBudget).toBe(true);
    expect(digitGroups(view.percentText)).toEqual(["59"]);
    expect(view.barPercent).toBe(59.3);
    expect(digitGroups(view.budgetShortText)).toEqual(["25"]);
    expect(digitGroups(view.budgetText)).toEqual(["25"]);
  });

  it("lets the text say more than a hundred percent while the bar stops at full", () => {
    const view = buildUsageView(card({ cost: 30 }));
    expect(digitGroups(view.percentText)).toEqual(["120"]);
    expect(view.barPercent).toBe(100);
  });

  it("names no share above 999 percent", () => {
    expect(digitGroups(buildUsageView(card({ cost: 31_234.5 })).percentText)).toEqual(["999"]);
  });

  it("shows no share, bar or budget text without a budget", () => {
    const view = buildUsageView(card({ budget: null }));
    expect(view.hasBudget).toBe(false);
    expect(view.percentText).toBe("");
    expect(view.barPercent).toBe(0);
    expect(view.budgetShortText).toBe("");
    expect(view.budgetText).toBe("");
  });

  it("splits the tokens into input and output so the two parts fill the bar", () => {
    const view = buildUsageView(card());
    expect(view.inPercent).toBe(77.2);
    expect(view.outPercent).toBe(22.8);
    expect(view.inPercent + view.outPercent).toBeCloseTo(100, 5);
  });

  it("leaves the split bar empty when there were no tokens", () => {
    const view = buildUsageView(card({ tokensIn: 0, tokensOut: 0 }));
    expect(view.inPercent).toBe(0);
    expect(view.outPercent).toBe(0);
    expect(view.tokensText).toBe("0");
  });

  it("writes the balance, with a sign when it is negative, or a placeholder when unknown", () => {
    expect(digitGroups(buildUsageView(card()).balanceText)).toEqual(["18", "20"]);
    expect(buildUsageView(card({ balance: -3.2 })).balanceText).toContain("-");
    expect(buildUsageView(card({ balance: 3.2 })).balanceText).not.toContain("-");
    const unknown = buildUsageView(card({ balance: null })).balanceText;
    expect(digitGroups(unknown)).toEqual([]);
    expect(unknown).not.toBe(buildUsageView(card()).balanceText);
  });

  it("lists the models with readable names", () => {
    const view = buildUsageView(card());
    expect(view.models).toHaveLength(2);
    expect(view.models[0]?.name).toBe("Claude 3.5 Sonnet");
    expect(digitGroups(view.models[0]?.tokensText ?? "")).toEqual(["9", "2"]);
    expect(digitGroups(view.models[0]?.costText ?? "")).toEqual(["7", "40"]);
    expect(buildUsageView(card({ models: [] })).models).toEqual([]);
  });
});

describe("the chart", () => {
  it("names the amount of a day with spend and nothing for a day without", () => {
    const days = card().days.map((entry, index) => ({ ...entry, cost: index === 2 ? 3.5 : 0 }));
    const texts = buildUsageView(card({ days })).bars.map((bar) => bar.costText);
    expect(digitGroups(texts[2] ?? "")).toEqual(["3", "50"]);
    expect(texts.filter((text) => text !== "")).toHaveLength(1);
  });

  it("scales the bars to the highest day and marks the peak and today", () => {
    const view = buildUsageView(card());
    expect(view.bars).toHaveLength(7);
    expect(view.bars.map((bar) => bar.heightPercent)).toEqual([16, 32, 6, 65, 100, 48, 40]);
    expect(view.bars.map((bar) => bar.kind)).toEqual(["day", "day", "day", "day", "peak", "day", "today"]);
    expect(view.bars.map((bar) => bar.isToday)).toEqual([false, false, false, false, false, false, true]);
    expect(digitGroups(view.peakText)).toEqual(["3", "10"]);
    expect(view.bars.every((bar) => bar.label.length === 2)).toBe(true);
  });

  it("lets today be the peak when it ties with an earlier day", () => {
    const days = card().days.map((day, index) => ({ ...day, cost: index === 2 || index === 6 ? 5 : 1 }));
    const kinds = buildUsageView(card({ days })).bars.map((bar) => bar.kind);
    expect(kinds[6]).toBe("peak");
    expect(kinds[2]).toBe("day");
  });

  it("draws every day as a stub and names no peak when nothing was spent", () => {
    const days = card().days.map((day) => ({ ...day, cost: 0 }));
    const view = buildUsageView(card({ days }));
    expect(view.bars.every((bar) => bar.heightPercent === 6)).toBe(true);
    expect(view.bars.map((bar) => bar.kind)).toEqual(["day", "day", "day", "day", "day", "day", "today"]);
    expect(view.peakText).toBe("");
  });

  it("keeps a small day visible", () => {
    const days = card().days.map((day, index) => ({ ...day, cost: index === 0 ? 0.001 : 10 }));
    expect(buildUsageView(card({ days })).bars[0]?.heightPercent).toBe(6);
  });
});

describe("the balance line", () => {
  it("is a placeholder text when the balance is unknown, not an empty one", () => {
    expect(buildUsageView(card({ balance: null })).balanceText).not.toBe("");
  });

  it("puts a minus sign in front of a negative amount only", () => {
    const positive = buildUsageView(card({ balance: 3.2 })).balanceText;
    const negative = buildUsageView(card({ balance: -3.2 })).balanceText;
    expect(negative.replace("-", "")).toBe(positive);
    expect(negative).not.toBe(positive);
    expect(buildUsageView(card({ balance: 0 })).balanceText).not.toContain("-");
  });
});

describe("the colours and geometry of the round view", () => {
  it("is over budget only when more than a set budget is spent", () => {
    expect(buildUsageView(card()).overBudget).toBe(false);
    expect(buildUsageView(card({ cost: 25 })).overBudget).toBe(false);
    expect(buildUsageView(card({ budget: null })).overBudget).toBe(false);
    expect(buildUsageView(card({ budget: null }))).toMatchObject({ percentText: "", barPercent: 0 });
  });

  it("ends the arc at the spent share and places the bars on a common base", () => {
    const view = buildUsageView(card());
    const round = buildRoundUsageView(view);
    expect(round.strokes[1]).toMatchObject({
      d: arcPath(224, 225, 225 + (270 * view.barPercent) / 100),
      color: "var(--lime)",
    });
    expect(round.bars.map((bar) => bar.y + bar.height)).toEqual(Array.from({ length: 7 }, () => 338));
  });

  it("colours today's bar apart, and everything amber when outdated", () => {
    expect(buildRoundUsageView(buildUsageView(card())).bars[6]?.color).toBe("var(--violet-light)");
    const stale = buildRoundUsageView(buildUsageView(card({ stale: true })));
    expect(stale.bars.every((bar) => bar.color === "var(--amber)")).toBe(true);
  });
});

describe("the spelling of a GLM model", () => {
  it("keeps the abbreviation in capitals", () => {
    expect(modelDisplayName("z-ai/glm-4.5")).toBe("GLM 4.5");
  });
});
