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
