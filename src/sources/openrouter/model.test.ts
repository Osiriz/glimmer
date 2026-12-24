import { describe, expect, it } from "vitest";
import {
  AnalyticsResponseSchema,
  CreditsResponseSchema,
  DAY_MS,
  DailyRowSchema,
  ModelRowSchema,
  OPENROUTER_BUDGET_MAX,
  OPENROUTER_KEY_PATTERN,
  OPENROUTER_MODEL_COUNT,
  OpenrouterBudgetSchema,
  OpenrouterCardSchema,
  OpenrouterStatusSchema,
  buildUsageCard,
  lenientRows,
  parseBudget,
  utcDayStart,
  utcMonthStart,
} from "./model";
import { messageCard } from "../../sourcekit/messageCard";
import type { DailyRow, ModelRow, UsageData } from "./model";

const TODAY = Date.UTC(2026, 11, 11);
const MONTH = Date.UTC(2026, 11, 1);

/**
 * One day of the daily answer, already parsed.
 * @param daysAgo how many days before today
 * @param cost the spend of that day
 * @param more the other figures of the row
 * @returns the row
 */
function day(daysAgo: number, cost: number, more: Partial<DailyRow> = {}): DailyRow {
  return { dayMs: TODAY - daysAgo * DAY_MS, cost, requests: 10, tokensIn: 1000, tokensOut: 250, ...more };
}

/**
 * The answers of one refresh.
 * @param daily the daily rows
 * @param models the model rows
 * @param balance the credits left
 * @returns the data
 */
function data(daily: DailyRow[], models: ModelRow[] = [], balance: number | null = null): UsageData {
  return { todayMs: TODAY, daily, models, balance };
}

describe("OPENROUTER_KEY_PATTERN", () => {
  it("accepts an OpenRouter key", () => {
    expect(OPENROUTER_KEY_PATTERN.test(`sk-or-v1-${"0123456789abcdef".repeat(4)}`)).toBe(true);
  });

  it.each([
    "",
    "sk-or-",
    "sk-or-v1-short",
    `sk-ant-${"a".repeat(40)}`,
    `sk-or-v1-${"a".repeat(40)} `,
    `sk-or-v1-${"a".repeat(40)}\n`,
    `sk-or-v1-${"a".repeat(300)}`,
    `sk-or-v1-${"a".repeat(30)}é`,
  ])("refuses %j (anything that could break out of a header included)", (text) => {
    expect(OPENROUTER_KEY_PATTERN.test(text)).toBe(false);
  });
});

describe("parseBudget", () => {
  it("reads an empty field as no budget", () => {
    expect(parseBudget("")).toEqual({ ok: true, value: null });
    expect(parseBudget("   ")).toEqual({ ok: true, value: null });
  });

  it.each([
    ["25", 25],
    [" 24.5 ", 24.5],
    ["24,50", 24.5],
    ["0.01", 0.01],
    [String(OPENROUTER_BUDGET_MAX), OPENROUTER_BUDGET_MAX],
  ])("reads %j as %d", (text, value) => {
    expect(parseBudget(text)).toEqual({ ok: true, value });
  });

  it.each(["0", "0.00", "-5", "abc", "25$", "1e3", "1.234", "1,234.5", "1000001", "12345678", "25.", ".5"])(
    "refuses %j",
    (text) => {
      expect(parseBudget(text)).toEqual({ ok: false });
    },
  );
});

describe("OpenrouterBudgetSchema", () => {
  it("accepts a positive amount or none", () => {
    expect(OpenrouterBudgetSchema.parse(25)).toBe(25);
    expect(OpenrouterBudgetSchema.parse(null)).toBeNull();
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, OPENROUTER_BUDGET_MAX + 1, "25", undefined])(
    "refuses %j",
    (value) => {
      expect(OpenrouterBudgetSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe("OpenrouterStatusSchema", () => {
  it("has the two flags and nothing secret", () => {
    expect(OpenrouterStatusSchema.parse({ hasKey: true, encryptionAvailable: false, key: "x" })).toEqual({
      hasKey: true,
      encryptionAvailable: false,
    });
    expect(OpenrouterStatusSchema.safeParse({ hasKey: true }).success).toBe(false);
  });
});

describe("the day boundaries", () => {
  it("find the UTC day and month of a time", () => {
    const noon = TODAY + 12 * 3_600_000;
    expect(utcDayStart(noon)).toBe(TODAY);
    expect(utcDayStart(TODAY)).toBe(TODAY);
    expect(utcMonthStart(noon)).toBe(MONTH);
    expect(utcMonthStart(Date.UTC(2027, 0, 1, 0, 0, 1))).toBe(Date.UTC(2027, 0, 1));
    expect(utcMonthStart(Date.UTC(2026, 11, 31, 23, 59, 59))).toBe(MONTH);
  });
});

describe("DailyRowSchema", () => {
  const row = {
    date__day: "2026-12-10T00:00:00.000Z",
    total_usage: 1.5,
    request_count: 12,
    tokens_prompt: 3000,
    tokens_completion: 500,
  };

  it("reads a row of the daily answer", () => {
    expect(DailyRowSchema.parse(row)).toEqual({
      dayMs: Date.UTC(2026, 11, 10),
      cost: 1.5,
      requests: 12,
      tokensIn: 3000,
      tokensOut: 500,
    });
  });

  it("snaps a time within the day to the day", () => {
    expect(DailyRowSchema.parse({ ...row, date__day: "2026-12-10T05:30:00Z" }).dayMs).toBe(
      Date.UTC(2026, 11, 10),
    );
  });

  it("accepts numbers that arrive as text and never goes below zero", () => {
    const parsed = DailyRowSchema.parse({
      ...row,
      total_usage: "2.25",
      request_count: "7",
      tokens_prompt: -4,
    });
    expect(parsed).toMatchObject({ cost: 2.25, requests: 7, tokensIn: 0 });
  });

  it("falls back to zero for a broken figure other than the spend", () => {
    const parsed = DailyRowSchema.parse({
      ...row,
      request_count: "many",
      tokens_prompt: null,
      tokens_completion: {},
    });
    expect(parsed).toMatchObject({ requests: 0, tokensIn: 0, tokensOut: 0, cost: 1.5 });
  });

  it.each([
    ["no date", { ...row, date__day: undefined }],
    ["a date that is not one", { ...row, date__day: "yesterday" }],
    ["a date that is a number", { ...row, date__day: 20261210 }],
    ["no spend", { ...row, total_usage: undefined }],
    ["a spend that is text", { ...row, total_usage: "a lot" }],
    ["an endless spend", { ...row, total_usage: "1e999" }],
    ["no object", "row"],
  ])("refuses a row with %s", (_name, value) => {
    expect(DailyRowSchema.safeParse(value).success).toBe(false);
  });
});

describe("ModelRowSchema", () => {
  it("reads a row of the model answer", () => {
    expect(
      ModelRowSchema.parse({ model: "openai/gpt-4o", total_usage: 4.85, tokens_total: 5_100_000 }),
    ).toEqual({
      model: "openai/gpt-4o",
      cost: 4.85,
      tokens: 5_100_000,
    });
  });

  it("falls back to no tokens, but not to no model or no spend", () => {
    expect(ModelRowSchema.parse({ model: "a/b", total_usage: 1 }).tokens).toBe(0);
    expect(ModelRowSchema.safeParse({ total_usage: 1 }).success).toBe(false);
    expect(ModelRowSchema.safeParse({ model: "", total_usage: 1 }).success).toBe(false);
    expect(ModelRowSchema.safeParse({ model: "x".repeat(101), total_usage: 1 }).success).toBe(false);
    expect(ModelRowSchema.safeParse({ model: "a/b" }).success).toBe(false);
  });
});

describe("the answer envelopes", () => {
  it("accepts the nested data of an analytics answer and refuses other shapes", () => {
    expect(AnalyticsResponseSchema.parse({ data: { data: [1, "x"], metadata: {} } }).data.data).toEqual([
      1,
      "x",
    ]);
    expect(AnalyticsResponseSchema.safeParse({ data: [] }).success).toBe(false);
    expect(AnalyticsResponseSchema.safeParse({ data: { data: "rows" } }).success).toBe(false);
    expect(AnalyticsResponseSchema.safeParse(null).success).toBe(false);
  });

  it("reads the credits", () => {
    expect(
      CreditsResponseSchema.parse({ data: { total_credits: 100.5, total_usage: "25.75" } }).data,
    ).toEqual({
      total_credits: 100.5,
      total_usage: 25.75,
    });
    expect(CreditsResponseSchema.safeParse({ data: { total_credits: 100 } }).success).toBe(false);
  });
});

describe("lenientRows", () => {
  const schema = ModelRowSchema;

  it("keeps the rows that fit and drops the others", () => {
    const rows = lenientRows(schema, [{ model: "a/b", total_usage: 1 }, { nonsense: true }, 7]);
    expect(rows).toEqual([{ model: "a/b", cost: 1, tokens: 0 }]);
  });

  it("returns no rows for an answer without rows", () => {
    expect(lenientRows(schema, [])).toEqual([]);
  });

  it("returns null when there were rows and none fits", () => {
    expect(lenientRows(schema, [{ nonsense: true }, 7])).toBeNull();
  });
});

describe("buildUsageCard", () => {
  it("adds up the month, picks today and the last seven days", () => {
    const card = buildUsageCard(
      data([day(0, 1.24), day(1, 3.1), day(2, 0.5), day(9, 2), day(10, 1)], [], null),
      25,
      false,
    );
    expect(card).toMatchObject({
      kind: "usage",
      stale: false,
      monthMs: MONTH,
      cost: 7.84,
      today: 1.24,
      budget: 25,
      balance: null,
      requests: 50,
      tokensIn: 5000,
      tokensOut: 1250,
    });
    expect(card.days.map((entry) => entry.cost)).toEqual([0, 0, 0, 0, 0.5, 3.1, 1.24]);
    expect(card.days.map((entry) => entry.dayMs)).toEqual(
      [6, 5, 4, 3, 2, 1, 0].map((ago) => TODAY - ago * DAY_MS),
    );
  });

  it("counts the days before the month only in the chart, not in the totals", () => {
    const early = Date.UTC(2026, 11, 3);
    const card = buildUsageCard(
      {
        ...data([]),
        todayMs: early,
        daily: [
          { ...day(0, 1), dayMs: early },
          { ...day(0, 4), dayMs: Date.UTC(2026, 10, 30) },
        ],
      },
      null,
      false,
    );
    expect(card.cost).toBe(1);
    expect(card.requests).toBe(10);
    expect(card.monthMs).toBe(MONTH);
    expect(card.days.at(-1)).toEqual({ dayMs: early, cost: 1 });
    expect(card.days.find((entry) => entry.dayMs === Date.UTC(2026, 10, 30))?.cost).toBe(4);
  });

  it("adds several rows of one day and ignores a day after today", () => {
    const card = buildUsageCard(
      data([day(0, 1), day(0, 2), { ...day(0, 50), dayMs: TODAY + DAY_MS }]),
      null,
      false,
    );
    expect(card.today).toBe(3);
    expect(card.cost).toBe(3);
  });

  it("shows zeros without any usage", () => {
    const card = buildUsageCard(data([]), null, true);
    expect(card).toMatchObject({ stale: true, cost: 0, today: 0, requests: 0, budget: null });
    expect(card.days).toHaveLength(7);
    expect(card.models).toEqual([]);
  });

  it("rounds the money and keeps the balance that was computed", () => {
    const card = buildUsageCard(data([day(0, 0.1), day(1, 0.2)], [], 18.123_456), null, false);
    expect(card.cost).toBe(0.3);
    expect(card.balance).toBe(18.1235);
    expect(buildUsageCard(data([], [], -2.5), null, false).balance).toBe(-2.5);
  });

  it("lists the models with the highest spend first and cuts the list", () => {
    const models: ModelRow[] = [
      { model: "a/low", cost: 0.5, tokens: 10 },
      { model: "a/free-big", cost: 0, tokens: 9000 },
      { model: "a/free-small", cost: 0, tokens: 5 },
      { model: "a/top", cost: 7.4, tokens: 9_200_000.4 },
      { model: "a/mid", cost: 4.85, tokens: 5_100_000 },
      { model: "a/extra", cost: 0.1, tokens: 1 },
    ];
    const card = buildUsageCard(data([], models), null, false);
    expect(card.models.map((entry) => entry.model)).toEqual([
      "a/top",
      "a/mid",
      "a/low",
      "a/extra",
      "a/free-big",
      "a/free-small",
    ]);
    const many = Array.from({ length: OPENROUTER_MODEL_COUNT + 2 }, (_unused, index) => ({
      model: `a/${index}`,
      cost: index,
      tokens: 1,
    }));
    const cut = buildUsageCard(data([], many), null, false).models;
    expect(cut).toHaveLength(OPENROUTER_MODEL_COUNT);
    expect(cut.at(-1)?.model).toBe("a/2");
    expect(card.models[0]).toEqual({ model: "a/top", tokens: 9_200_000, cost: 7.4 });
    const free = buildUsageCard(data([], models.slice(1, 3)), null, false);
    expect(free.models.map((entry) => entry.model)).toEqual(["a/free-big", "a/free-small"]);
  });

  it("builds a card its own schema accepts", () => {
    const card = buildUsageCard(data([day(0, 1)], [{ model: "a/b", cost: 1, tokens: 3 }], 5), 25, false);
    expect(OpenrouterCardSchema.parse(card)).toEqual(card);
  });
});

describe("OpenrouterCardSchema", () => {
  it("accepts a message card and refuses a usage card with the wrong number of days", () => {
    expect(OpenrouterCardSchema.safeParse(messageCard("offline", "t", "d")).success).toBe(true);
    const card = buildUsageCard(data([]), null, false);
    expect(OpenrouterCardSchema.safeParse({ ...card, days: card.days.slice(1) }).success).toBe(false);
    expect(OpenrouterCardSchema.safeParse({ ...card, cost: -1 }).success).toBe(false);
    expect(OpenrouterCardSchema.safeParse({ ...card, budget: 0 }).success).toBe(false);
  });
});

/**
 * A key of the right prefix with a tail of the given length.
 * @param tail the number of characters after the prefix
 * @returns the key text
 */
function key(tail: number): string {
  return `sk-or-${"a".repeat(tail)}`;
}

describe("OPENROUTER_KEY_PATTERN boundaries", () => {
  it("needs the key to start at the first character", () => {
    expect(OPENROUTER_KEY_PATTERN.test(`x${key(40)}`)).toBe(false);
    expect(OPENROUTER_KEY_PATTERN.test(` ${key(40)}`)).toBe(false);
  });

  it("takes between 16 and 256 characters after the prefix and the URL-safe ones only", () => {
    expect(OPENROUTER_KEY_PATTERN.test(key(15))).toBe(false);
    expect(OPENROUTER_KEY_PATTERN.test(key(16))).toBe(true);
    expect(OPENROUTER_KEY_PATTERN.test(key(256))).toBe(true);
    expect(OPENROUTER_KEY_PATTERN.test(key(257))).toBe(false);
    expect(OPENROUTER_KEY_PATTERN.test(`sk-or-${"aB3_-".repeat(8)}`)).toBe(true);
    expect(OPENROUTER_KEY_PATTERN.test(`sk-or-${"a".repeat(15)}+`)).toBe(false);
  });
});

/**
 * The spend a daily row reads from a text.
 * @param text the value of the row's total_usage
 * @returns the spend, or null when the row is refused
 */
function spendOfText(text: string): number | null {
  const parsed = DailyRowSchema.safeParse({ date__day: "2026-12-10T00:00:00.000Z", total_usage: text });
  return parsed.success ? parsed.data.cost : null;
}

describe("numbers that arrive as text", () => {
  it.each([
    ["12", 12],
    ["0", 0],
    ["-3", 0],
    ["-0.5", 0],
    ["12.5", 12.5],
    ["1e3", 1000],
    ["1E3", 1000],
    ["2e10", 2e10],
    ["1e-2", 0.01],
    ["1e+2", 100],
    ["1.5e2", 150],
  ])("reads %j as %d", (text, value) => {
    expect(spendOfText(text)).toBe(value);
  });

  it.each(["", "x2", "2x", "0x10", "1 ", " 1", "1\n", "1.", ".5", "1e", "1e+", "1.5.2", "--1", "+1", "1,5"])(
    "refuses %j",
    (text) => {
      expect(spendOfText(text)).toBeNull();
    },
  );
});

describe("model order on equal spend", () => {
  it("puts the model with more tokens first whatever the order of the answer", () => {
    const small: ModelRow = { model: "a/small", cost: 0, tokens: 5 };
    const big: ModelRow = { model: "a/big", cost: 0, tokens: 9000 };
    const mid: ModelRow = { model: "a/mid", cost: 0, tokens: 500 };
    for (const answer of [
      [small, big],
      [big, small],
    ]) {
      const names = buildUsageCard(data([], answer), null, false).models.map((entry) => entry.model);
      expect(names).toEqual(["a/big", "a/small"]);
    }
    const names = buildUsageCard(data([], [small, mid, big]), null, false).models.map((entry) => entry.model);
    expect(names).toEqual(["a/big", "a/mid", "a/small"]);
  });
});
