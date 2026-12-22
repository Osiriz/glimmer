/**
 * Dependency-free helpers of the OpenRouter card (money, token counts, model names, calendar
 * labels). Kept apart from model.ts so the template page can use them without bundling the
 * zod schemas.
 */

const COMPACT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"] as const;
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;

/** Words whose spelling is not plain title case. */
const BRAND_WORDS: Readonly<Record<string, string>> = {
  gpt: "GPT",
  deepseek: "DeepSeek",
  llama: "Llama",
  qwen: "Qwen",
  glm: "GLM",
  mistral: "Mistral",
};

/** Longest model name the card carries (the page cuts it with an ellipsis anyway). */
const MODEL_NAME_MAX_LENGTH = 48;

/**
 * An amount of US dollars, short enough for a key figure of a small tile.
 * @param usd the amount
 * @returns for example "$14.82", "<$0.01" (a non-zero amount below one cent), "$1,235" or "$123K"
 */
export function formatUsd(usd: number): string {
  const cents = Math.round(usd * 100);
  if (usd > 0 && cents === 0) return "<$0.01";
  // Judged after rounding, so $999.999 does not read "$1000.00".
  if (cents < 100_000) return `$${(cents / 100).toFixed(2)}`;
  if (usd < 100_000) return `$${Math.round(usd).toLocaleString("en-US")}`;
  return `$${Math.round(usd / 1000)}K`;
}

/**
 * A budget the user typed, without cents when it has none.
 * @param usd the budget
 * @returns for example "$25" or "$24.50"
 */
export function formatBudget(usd: number): string {
  return Number.isInteger(usd) ? `$${usd.toLocaleString("en-US")}` : formatUsd(usd);
}

/**
 * A token count in the compact form.
 * @param tokens the count
 * @returns for example "842", "9.2K", "18.4M" or "1.2B"
 */
export function formatTokens(tokens: number): string {
  return COMPACT.format(tokens);
}

/**
 * The month of a UTC time as the short label of the header.
 * @param ms the time in epoch ms
 * @returns for example "DEC"
 */
export function monthLabel(ms: number): string {
  return MONTHS[new Date(ms).getUTCMonth()] ?? "";
}

/**
 * The weekday of a UTC time as the two-letter label under a bar.
 * @param ms the time in epoch ms
 * @returns for example "Fr"
 */
export function weekdayLabel(ms: number): string {
  return WEEKDAYS[new Date(ms).getUTCDay()] ?? "";
}

/**
 * Turn the slug OpenRouter names a model by into a readable name.
 * The vendor prefix and a variant suffix are dropped, the words are capitalised; this is a guess
 * from the spelling (the real display names would need the large model list of the API).
 * @param slug for example "anthropic/claude-3.5-sonnet" or "meta-llama/llama-3.1-70b-instruct:free"
 * @returns for example "Claude 3.5 Sonnet"; the slug itself when nothing readable is left
 */
export function modelDisplayName(slug: string): string {
  const withoutVendor = slug.slice(slug.lastIndexOf("/") + 1);
  const withoutVariant = withoutVendor.replace(/:.*$/s, "");
  const words = withoutVariant.split(/[-_\s]+/).filter((word) => word !== "");
  if (words.length === 0) return slug.slice(0, MODEL_NAME_MAX_LENGTH);
  const parts: string[] = [];
  for (const [index, word] of words.entries()) {
    const lower = word.toLowerCase();
    const text =
      BRAND_WORDS[lower] ?? (/^\d/.test(word) ? word : lower.charAt(0).toUpperCase() + lower.slice(1));
    // "GPT-4o" keeps its hyphen, every other word pair is separated by a space.
    const previous = words[index - 1]?.toLowerCase();
    const joiner = previous === "gpt" && /^\d/.test(word) ? "-" : " ";
    parts.push(index === 0 ? text : joiner + text);
  }
  return parts.join("").slice(0, MODEL_NAME_MAX_LENGTH);
}
