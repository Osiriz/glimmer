/**
 * Dependency-free text helpers of the Unraid card (sizes, uptime, ratio). Kept apart from model.ts so the template page can use them
 * without bundling the zod schemas.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Binary size units (1 KB = 1024 B), the way Unraid reports capacities. */
const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"] as const;
/** Index of the first unit that shows a decimal ("GB"). */
const FIRST_DECIMAL_UNIT = 3;

/** A size split into a number text and its unit. */
interface SizeParts {
  readonly value: string;
  readonly unit: string;
}

/**
 * Split a byte count into a rounded number text and a unit.
 * @param bytes the size in bytes (negative and non-finite values count as 0)
 * @returns the number text (one decimal from GB up, without a trailing ".0") and the unit
 */
function sizeParts(bytes: number): SizeParts {
  let value = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  let result: SizeParts = { value: "0", unit: "B" };
  for (const [index, unit] of UNITS.entries()) {
    const rounded = index < FIRST_DECIMAL_UNIT ? Math.round(value) : Math.round(value * 10) / 10;
    result = { value: String(rounded), unit };
    // Stay in this unit unless the rounded value reaches 1024 (1023.96 GB shows as 1 TB).
    if (rounded < 1024) break;
    value /= 1024;
  }
  return result;
}

/**
 * A size in binary units.
 * @param bytes the size in bytes
 * @returns for example "420 GB", "37.1 GB" or "28.4 TB" (decimal point, no trailing ".0")
 */
export function formatBytes(bytes: number): string {
  const { value, unit } = sizeParts(bytes);
  return `${value} ${unit}`;
}

/**
 * Used and total size side by side; the unit is shown once when both share it.
 * @param usedBytes the used size in bytes
 * @param totalBytes the total size in bytes
 * @returns for example "28.4 / 40 TB" or "420 GB / 2 TB"
 */
export function formatCapacityPair(usedBytes: number, totalBytes: number): string {
  const used = sizeParts(usedBytes);
  const total = sizeParts(totalBytes);
  return used.unit === total.unit
    ? `${used.value} / ${total.value} ${total.unit}`
    : `${used.value} ${used.unit} / ${total.value} ${total.unit}`;
}

/**
 * How long a server has been up, with minute resolution.
 * @param bootTimeMs when the server booted (epoch ms)
 * @param now the current time (epoch ms)
 * @returns for example "18d 4h", "4h 12m" or "12m" ("0m" when the boot time lies in the future)
 */
export function formatUptime(bootTimeMs: number, now: number): string {
  const elapsed = Math.max(0, now - bootTimeMs);
  const days = Math.floor(elapsed / DAY_MS);
  const hours = Math.floor((elapsed % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((elapsed % HOUR_MS) / MINUTE_MS);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/**
 * A running/total pair.
 * @param running how many are running
 * @param total how many exist
 * @returns for example "14 / 16"
 */
export function formatRatio(running: number, total: number): string {
  return `${running} / ${total}`;
}
