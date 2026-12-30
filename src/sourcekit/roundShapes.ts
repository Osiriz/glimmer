/**
 * The geometry of the round views: SVG paths on the 480x480 circle, for rings, arcs, pieces of a ring and ticks.
 * Angles are in degrees, clockwise, 0 at the top. Pure; `card/roundDraw.ts` puts the strokes into the page.
 */

/** Width and height the round views are drawn for. */
export const ROUND_SIZE = 480;

/** The colour of the part of a ring or of a tick that is not lit. */
export const ROUND_TRACK = "#ffffff24";

/** One line of a round view. */
export interface RoundStroke {
  /** The SVG path. */
  readonly d: string;
  /** A CSS colour; custom properties of the card work. */
  readonly color: string;
  /** The width of the line. */
  readonly width: number;
}

const CENTRE = ROUND_SIZE / 2;

/**
 * Two decimals are enough for a path.
 * @param value a coordinate
 * @returns the rounded coordinate
 */
function twoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * A point of a circle around the middle.
 * @param angle degrees, clockwise from the top
 * @param radius the radius
 * @returns "x y"
 */
export function roundPoint(angle: number, radius: number): string {
  const radians = (angle * Math.PI) / 180;
  return `${twoDecimals(CENTRE + radius * Math.sin(radians))} ${twoDecimals(CENTRE - radius * Math.cos(radians))}`;
}

/**
 * A piece of a circle: a ring (a sweep of 360), an arc or one segment of a ring.
 * @param radius the radius of the middle of the line
 * @param from the start angle
 * @param to the end angle, clockwise from the start
 * @returns the path; empty when there is nothing to draw
 */
export function arcPath(radius: number, from: number, to: number): string {
  const sweep = Math.min(360, to - from);
  if (!(sweep > 0)) return "";
  // Two halves: one SVG arc cannot close a circle.
  const middle = from + sweep / 2;
  const half = `A${radius} ${radius} 0 0 1 `;
  return `M${roundPoint(from, radius)}${half}${roundPoint(middle, radius)}${half}${roundPoint(from + sweep, radius)}`;
}

/**
 * A line towards the middle.
 * @param angle where
 * @param inner the radius of its inner end
 * @param outer the radius of its outer end
 * @returns the path
 */
export function tickPath(angle: number, inner: number, outer: number): string {
  return `M${roundPoint(angle, inner)}L${roundPoint(angle, outer)}`;
}
