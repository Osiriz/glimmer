/**
 * View model of the OpenRouter card: everything the template writes into the page (texts, bar
 * heights, the kind of each bar), computed from the card, DOM- and zod-free so it is unit-tested in
 * Node and the template page does not bundle the schemas.
 *
 * The words around the numbers ("Cost", "Tokens", "In", "Out", "req") are static text of the page;
 * this module only delivers what changes.
 */

import { formatBudget, formatTokens, formatUsd, modelDisplayName, monthLabel, weekdayLabel } from "./format";
import type { UsageCard } from "./model";
import { formatInteger, PLACEHOLDER } from "../../sourcekit/format";

/** The largest share the text names (the field is narrow; more only says "far over budget"). */
const MAX_PERCENT_TEXT = 999;
/** The smallest bar height in percent, so a day without spend is still visible as a stub. */
const BAR_MIN_PERCENT = 6;

/** What a bar of the chart stands for: the day with the highest spend, today, or any other day. */
export type BarKind = "peak" | "today" | "day";

/** One bar of the seven-day chart. */
export interface BarView {
  readonly label: string;
  /** What was spent that day, shown where the chart is large; empty without spend. */
  readonly costText: string;
  /** Height in percent of the chart's box. */
  readonly heightPercent: number;
  readonly kind: BarKind;
  /** True for the last day (its label is emphasised). */
  readonly isToday: boolean;
}

/** One row of the model list. */
export interface ModelView {
  readonly name: string;
  readonly tokensText: string;
  readonly costText: string;
}

/** Everything the page shows for a usage card. */
export interface UsageView {
  readonly stale: boolean;
  /** For example "DEC". */
  readonly monthText: string;
  /** For example "2026". */
  readonly yearText: string;
  /** The number of requests of the month, for example "1,284". */
  readonly requestsText: string;
  readonly costText: string;
  /** The share of the budget that is spent ("59%"); empty without a budget. */
  readonly percentText: string;
  /** Fill of the budget bar, 0–100 (the text may say more than 100 %). */
  readonly barPercent: number;
  readonly hasBudget: boolean;
  /** For example "Today $1.24". */
  readonly todayText: string;
  /** For example "/$25"; empty without a budget. */
  readonly budgetShortText: string;
  /** For example "Budget $25"; empty without a budget. */
  readonly budgetText: string;
  /** For example "Balance $18.20". */
  readonly balanceText: string;
  readonly tokensText: string;
  readonly tokensInText: string;
  readonly tokensOutText: string;
  /** Share of the input tokens in the split bar, 0–100 (0 when there were no tokens). */
  readonly inPercent: number;
  /** Share of the output tokens, so the two parts always fill the bar (0 when there were no tokens). */
  readonly outPercent: number;
  /** For example "Peak $3.10"; empty when nothing was spent. */
  readonly peakText: string;
  readonly bars: readonly BarView[];
  readonly models: readonly ModelView[];
}

/**
 * Round to one decimal.
 * @param value the number
 * @returns the number with one decimal
 */
function oneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * The bars of the chart.
 * @param days the seven days of the card, oldest first
 * @returns the bar of every day
 */
function buildBars(days: UsageCard["days"]): BarView[] {
  const highest = Math.max(...days.map((day) => day.cost));
  // On a tie the later day is the peak: "today" is then the highest bar of the week.
  const peakIndex = highest > 0 ? days.map((day) => day.cost).lastIndexOf(highest) : -1;
  return days.map((day, index) => {
    const isToday = index === days.length - 1;
    const kind: BarKind = index === peakIndex ? "peak" : isToday ? "today" : "day";
    return {
      label: weekdayLabel(day.dayMs),
      costText: day.cost > 0 ? formatUsd(day.cost) : "",
      heightPercent:
        highest > 0 ? Math.max(BAR_MIN_PERCENT, Math.round((day.cost / highest) * 100)) : BAR_MIN_PERCENT,
      kind,
      isToday,
    };
  });
}

/**
 * The balance line of the landscape footer.
 * @param balance the credits left, null when unknown
 * @returns for example "Balance $18.20" or "Balance —"
 */
function balanceLine(balance: number | null): string {
  if (balance === null) return `Balance ${PLACEHOLDER}`;
  return `Balance ${balance < 0 ? "-" : ""}${formatUsd(Math.abs(balance))}`;
}

/**
 * Everything the page shows for a usage card.
 * @param card the usage card
 * @returns the view model
 */
export function buildUsageView(card: UsageCard): UsageView {
  const tokens = card.tokensIn + card.tokensOut;
  const inPercent = tokens > 0 ? oneDecimal((card.tokensIn / tokens) * 100) : 0;
  const spent = card.budget === null ? null : (card.cost / card.budget) * 100;
  const highest = Math.max(...card.days.map((day) => day.cost));
  return {
    stale: card.stale,
    monthText: monthLabel(card.monthMs),
    yearText: String(new Date(card.monthMs).getUTCFullYear()),
    requestsText: formatInteger(card.requests),
    costText: formatUsd(card.cost),
    percentText: spent === null ? "" : `${Math.min(MAX_PERCENT_TEXT, Math.round(spent))}%`,
    barPercent: spent === null ? 0 : Math.min(100, oneDecimal(spent)),
    hasBudget: card.budget !== null,
    todayText: `Today ${formatUsd(card.today)}`,
    budgetShortText: card.budget === null ? "" : `/${formatBudget(card.budget)}`,
    budgetText: card.budget === null ? "" : `Budget ${formatBudget(card.budget)}`,
    balanceText: balanceLine(card.balance),
    tokensText: formatTokens(tokens),
    tokensInText: formatTokens(card.tokensIn),
    tokensOutText: formatTokens(card.tokensOut),
    inPercent,
    outPercent: tokens > 0 ? oneDecimal(100 - inPercent) : 0,
    peakText: highest > 0 ? `Peak ${formatUsd(highest)}` : "",
    bars: buildBars(card.days),
    models: card.models.map((row) => ({
      name: modelDisplayName(row.model),
      tokensText: formatTokens(row.tokens),
      costText: formatUsd(row.cost),
    })),
  };
}
