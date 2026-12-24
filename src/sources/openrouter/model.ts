/**
 * OpenRouter content source: the card the OpenRouter template shows, the input rules for the key and
 * the monthly budget, and the mapping of the OpenRouter API answers to the card.
 *
 * Everything here is free of Electron/DOM/network access so it is unit-tested in Node and shared
 * by the main process (builds the card) and the template page (renders it, type-only).
 *
 * The data comes from the OpenRouter management API (`https://openrouter.ai/api/v1`), which needs a
 * **management key** (a normal API key is refused with 403): `POST /analytics/query` for the daily
 * totals and the per-model totals, `GET /credits` for the balance. All days are UTC days, because that
 * is how OpenRouter counts. The answers are validated leniently: a row that does not fit is dropped,
 * and an answer that has rows but none usable is a "shape" error instead of a wrong card.
 */

import * as z from "zod";
import { MessageCardSchema } from "../../sourcekit/messageCard";

/** OpenRouter keys start with `sk-or-`; the tail is URL-safe characters (a space or control character can never be sent in a header). */
export const OPENROUTER_KEY_PATTERN = /^sk-or-[A-Za-z0-9_-]{16,256}$/;

/** Longest budget text the form accepts. */
export const OPENROUTER_BUDGET_INPUT_MAX_LENGTH = 10;
/** Largest budget in US dollars. */
export const OPENROUTER_BUDGET_MAX = 1_000_000;

/** The most models the card carries; the page shows as many as its size holds. */
export const OPENROUTER_MODEL_COUNT = 10;
/** How many days the bar chart shows (today and the six before). */
export const OPENROUTER_CHART_DAYS = 7;

/** Length of a UTC day. */
export const DAY_MS = 86_400_000;

/** The monthly budget as the user typed it: none, a usable amount or something that is not one. */
export type BudgetInput = { readonly ok: true; readonly value: number | null } | { readonly ok: false };

/**
 * Read the budget field. An empty field means no budget; a comma is accepted as the decimal sign.
 * @param text the text of the field
 * @returns the amount in US dollars (null: no budget), or `ok: false` when the text is not an amount
 */
export function parseBudget(text: string): BudgetInput {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: true, value: null };
  if (!/^\d{1,7}(?:[.,]\d{1,2})?$/.test(trimmed)) return { ok: false };
  const value = Number(trimmed.replace(",", "."));
  return value > 0 && value <= OPENROUTER_BUDGET_MAX ? { ok: true, value } : { ok: false };
}

/** What the start of the card is given: the budget in US dollars, null for none. */
export const OpenrouterBudgetSchema = z.number().finite().positive().max(OPENROUTER_BUDGET_MAX).nullable();

/** Result of the main-process key store query (no secrets). */
export const OpenrouterStatusSchema = z.object({
  hasKey: z.boolean(),
  encryptionAvailable: z.boolean(),
});
export type OpenrouterStatus = z.infer<typeof OpenrouterStatusSchema>;

const Money = z.number().finite().min(0);
const Count = z.number().int().min(0);

/** One day of the chart: the UTC midnight and what was spent. */
const DaySchema = z.object({ dayMs: z.number().int().min(0), cost: Money });
export type DayCard = z.infer<typeof DaySchema>;

/** One model of the list, named by the slug OpenRouter uses ("anthropic/claude-3.5-sonnet"). */
const ModelSchema = z.object({ model: z.string().min(1).max(100), tokens: Count, cost: Money });
export type ModelCard = z.infer<typeof ModelSchema>;

/**
 * The usage card the template renders. The money is in US dollars rounded to four decimals, the
 * month and the days are UTC.
 */
export const UsageCardSchema = z.object({
  kind: z.literal("usage"),
  /** True when the latest refresh failed and the numbers may be outdated. */
  stale: z.boolean(),
  /** First day of the month the totals belong to (UTC midnight, epoch ms). */
  monthMs: z.number().int().min(0),
  /** Spent in the month so far. */
  cost: Money,
  /** Spent today (UTC). */
  today: Money,
  /** The monthly budget the user entered, null for none. */
  budget: z.number().finite().positive().nullable(),
  /** Credits left (bought minus used), null when OpenRouter did not tell. */
  balance: z.number().finite().nullable(),
  requests: Count,
  tokensIn: Count,
  tokensOut: Count,
  /** The last seven days, oldest first, today last. */
  days: z.array(DaySchema).length(OPENROUTER_CHART_DAYS),
  /** The models of the month with the highest spend, highest first. */
  models: z.array(ModelSchema).max(OPENROUTER_MODEL_COUNT),
});
export type UsageCard = z.infer<typeof UsageCardSchema>;

/** Everything the template can be asked to show. */
export const OpenrouterCardSchema = z.discriminatedUnion("kind", [UsageCardSchema, MessageCardSchema]);
export type OpenrouterCard = z.infer<typeof OpenrouterCardSchema>;

// ---------------------------------------------------------------------------
// API answers and their mapping to the card
// ---------------------------------------------------------------------------

/** A number that may arrive as a numeric string; never negative (a refund must not draw below zero). */
const Metric = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i)
      .transform(Number),
  ])
  .pipe(z.number().finite())
  .transform((value) => Math.max(0, value));

/** A row of the daily query: one UTC day with its totals. */
export const DailyRowSchema = z
  .object({
    date__day: z
      .string()
      .transform((text) => Date.parse(text))
      .pipe(z.number().finite()),
    total_usage: Metric,
    request_count: Metric.catch(0),
    tokens_prompt: Metric.catch(0),
    tokens_completion: Metric.catch(0),
  })
  .transform((row) => ({
    dayMs: Math.floor(row.date__day / DAY_MS) * DAY_MS,
    cost: row.total_usage,
    requests: row.request_count,
    tokensIn: row.tokens_prompt,
    tokensOut: row.tokens_completion,
  }));
export type DailyRow = z.infer<typeof DailyRowSchema>;

/** A row of the per-model query. */
export const ModelRowSchema = z
  .object({
    model: z.string().min(1).max(100),
    total_usage: Metric,
    tokens_total: Metric.catch(0),
  })
  .transform((row) => ({ model: row.model, cost: row.total_usage, tokens: row.tokens_total }));
export type ModelRow = z.infer<typeof ModelRowSchema>;

/** `POST /analytics/query`: the rows are checked one by one by {@link lenientRows}. */
export const AnalyticsResponseSchema = z.object({ data: z.object({ data: z.array(z.unknown()) }) });

/** `GET /credits`. */
export const CreditsResponseSchema = z.object({
  data: z.object({ total_credits: Metric, total_usage: Metric }),
});

/** What one refresh collected. */
export interface UsageData {
  /** UTC midnight of the day the data was asked for (the last day of the chart). */
  readonly todayMs: number;
  readonly daily: readonly DailyRow[];
  readonly models: readonly ModelRow[];
  /** Credits left, null when the credits answer failed. */
  readonly balance: number | null;
}

/**
 * Check the rows of an analytics answer one by one.
 * @param schema the schema of a row
 * @param rows the rows of the answer
 * @returns the rows that fit; null when there were rows and none of them fits (the answer is not what was asked for)
 */
export function lenientRows<T>(schema: z.ZodType<T>, rows: readonly unknown[]): T[] | null {
  const valid: T[] = [];
  for (const row of rows) {
    const parsed = schema.safeParse(row);
    if (parsed.success) valid.push(parsed.data);
  }
  return rows.length > 0 && valid.length === 0 ? null : valid;
}

/**
 * The UTC midnight of the day a time falls on.
 * @param ms the time in epoch ms
 * @returns the start of that UTC day
 */
export function utcDayStart(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

/**
 * The first day of the UTC month a time falls in.
 * @param ms the time in epoch ms
 * @returns the start of that month (UTC midnight)
 */
export function utcMonthStart(ms: number): number {
  const date = new Date(ms);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

/**
 * Round money to four decimals (a hundredth of a cent), so float noise does not repaint the card.
 * @param usd the amount
 * @returns the rounded amount
 */
function round4(usd: number): number {
  return Math.round(usd * 10_000) / 10_000;
}

/**
 * Build the card from one refresh.
 * @param data the answers of the refresh
 * @param budget the monthly budget in US dollars, null for none
 * @param stale true when the latest refresh failed and these numbers are from an earlier one
 * @returns the validated-shape usage card
 */
export function buildUsageCard(data: UsageData, budget: number | null, stale: boolean): UsageCard {
  const monthMs = utcMonthStart(data.todayMs);
  let cost = 0;
  let requests = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  const perDay = new Map<number, number>();
  for (const row of data.daily) {
    // A day after "today" can only come from a clock that differs from OpenRouter's: not counted.
    if (row.dayMs > data.todayMs) continue;
    perDay.set(row.dayMs, (perDay.get(row.dayMs) ?? 0) + row.cost);
    if (row.dayMs < monthMs) continue;
    cost += row.cost;
    requests += row.requests;
    tokensIn += row.tokensIn;
    tokensOut += row.tokensOut;
  }
  const days = Array.from({ length: OPENROUTER_CHART_DAYS }, (_unused, index) => {
    const dayMs = data.todayMs - (OPENROUTER_CHART_DAYS - 1 - index) * DAY_MS;
    return { dayMs, cost: round4(perDay.get(dayMs) ?? 0) };
  });
  const models = data.models
    .toSorted((a, b) => b.cost - a.cost || b.tokens - a.tokens)
    .slice(0, OPENROUTER_MODEL_COUNT)
    .map((row) => ({ model: row.model, tokens: Math.round(row.tokens), cost: round4(row.cost) }));
  return {
    kind: "usage",
    stale,
    monthMs,
    cost: round4(cost),
    today: round4(perDay.get(data.todayMs) ?? 0),
    budget,
    balance: data.balance === null ? null : round4(data.balance),
    requests: Math.round(requests),
    tokensIn: Math.round(tokensIn),
    tokensOut: Math.round(tokensOut),
    days,
    models,
  };
}
