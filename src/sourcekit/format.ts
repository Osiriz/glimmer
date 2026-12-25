/**
 * Dependency-free text helpers several cards use (numbers, percent, temperature, usage level). Without zod, so the
 * card pages can import them without bundling the schemas.
 */

/** Shown wherever a value is unknown. */
export const PLACEHOLDER = "—";

/** How full a bar is; drives its colour. */
export type UsageLevel = "normal" | "warn" | "critical";

/**
 * Whole-number percent text.
 * @param percent the value in percent
 * @returns for example "64%"
 */
export function formatPercent(percent: number): string {
  return `${Math.round(percent)}%`;
}

/**
 * Colour level of a usage bar.
 * @param percent the usage in percent (0–100)
 * @returns "critical" from 90 %, "warn" from 75 %, otherwise "normal"
 */
export function usageLevel(percent: number): UsageLevel {
  if (percent >= 90) return "critical";
  if (percent >= 75) return "warn";
  return "normal";
}

/**
 * Temperature text.
 * @param celsius the temperature in °C, null when unknown
 * @returns for example "48°C", or the placeholder
 */
export function formatTemp(celsius: number | null): string {
  return celsius === null ? PLACEHOLDER : `${Math.round(celsius)}°C`;
}

/**
 * Count with a singular or plural noun.
 * @param count the number of items
 * @param singular the noun for exactly one item
 * @param plural the noun for any other count
 * @returns for example "1 Disk" or "6 Disks"
 */
export function formatQuantity(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * Clamp a percentage into the range a bar can show.
 * @param percent the value in percent
 * @returns the value limited to 0–100 (0 for non-finite input)
 */
export function clampPercent(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.min(100, Math.max(0, percent));
}

/**
 * Format an integer with thousands separators (1,234).
 * @param value the number to format
 * @returns the formatted number
 */
export function formatInteger(value: number): string {
  return value.toLocaleString("en-US");
}

/** Compact figures (12.3M). */
const COMPACT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/**
 * A count for a narrow place: with thousands separators, compact from ten million on.
 * @param value the number to format
 * @returns for example "9,874" or "12.3M"
 */
export function formatCount(value: number): string {
  return value < 10_000_000 ? formatInteger(value) : COMPACT.format(value);
}

/**
 * A clock time.
 * @param ms the time in epoch ms
 * @returns "HH:mm" in the local time zone, 24 hour clock
 */
export function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * How far a moment is away, in its largest unit.
 * @param at the moment
 * @param now the present
 * @returns for example "just now", "3 h ago" or "in 2 d"
 */
export function relativeText(at: number, now: number): string {
  const distance = Math.abs(now - at);
  if (distance < MINUTE_MS) return "just now";
  const text =
    distance < HOUR_MS
      ? `${Math.floor(distance / MINUTE_MS)} min`
      : distance < DAY_MS
        ? `${Math.floor(distance / HOUR_MS)} h`
        : `${Math.floor(distance / DAY_MS)} d`;
  return at > now ? `in ${text}` : `${text} ago`;
}
