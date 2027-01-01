/**
 * Pure logic of the badge lists in the settings: an ordered list the user fills by dragging
 * badges from a pool into a box (the Content Source Switcher's rotation, the cards of the
 * LibreHardwareMonitor screen). No DOM; the drag and drop wiring is in
 * renderer/controls/badgeList.ts.
 *
 * Every function returns a new list and never modifies its input.
 */

/**
 * Put an item into the list at a position. An item that is already in the list is moved there,
 * so one function serves both "drop from the pool" and "reorder".
 * @param order the current list
 * @param item the item to place
 * @param index the target position (clamped to the list)
 * @param max the most items the list may hold; a new item is refused when it is full
 * @returns a new list without duplicates (unchanged when the list is full and the item is new)
 */
export function placeItem<T extends string>(
  order: readonly T[],
  item: T,
  index: number,
  max = Number.POSITIVE_INFINITY,
): T[] {
  if (!order.includes(item) && order.length >= max) return [...order];
  const without = order.filter((entry) => entry !== item);
  const at = Math.min(Math.max(Math.trunc(index), 0), without.length);
  return [...without.slice(0, at), item, ...without.slice(at)];
}

/**
 * Take an item out of the list (it stays available in the badge pool).
 * @param order the current list
 * @param item the item to remove
 * @param min the fewest items the list must keep; the last ones cannot be removed
 * @returns a new list (unchanged when the item is not listed or the list is at its minimum)
 */
export function removeItem<T extends string>(order: readonly T[], item: T, min = 0): T[] {
  if (order.length <= min) return [...order];
  return order.filter((entry) => entry !== item);
}

/**
 * Move an item one step earlier or later (keyboard alternative to dragging).
 * @param order the current list
 * @param item the item to move
 * @param delta -1 for earlier, 1 for later
 * @returns a new list (unchanged when the item is missing or already at the edge)
 */
export function shiftItem<T extends string>(order: readonly T[], item: T, delta: -1 | 1): T[] {
  const from = order.indexOf(item);
  if (from === -1) return [...order];
  // A step beyond an edge is cut off there by placeItem, so the item stays where it is.
  return placeItem(order, item, from + delta);
}

/** Bounding box of a badge in the list box (client coordinates). */
export interface BadgeRect {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * Where a dragged badge lands in the list box: before the first badge that lies below the
 * pointer, or in the pointer's row and right of it. Badges are in reading order (they wrap).
 * @param rects the bounding boxes of the badges, in list order
 * @param x pointer x in client coordinates
 * @param y pointer y in client coordinates
 * @returns the insertion index (the list length means "at the end")
 */
export function dropIndexAt(rects: readonly BadgeRect[], x: number, y: number): number {
  const index = rects.findIndex((r) => y < r.top || (y <= r.bottom && x < (r.left + r.right) / 2));
  return index === -1 ? rects.length : index;
}
