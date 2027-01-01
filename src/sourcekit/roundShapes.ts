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
 * Equal pieces clockwise from the top, with gaps between their round ends. Above 24 pieces, pass one colour and
 * weight per state to draw one arc per state instead; present states retain at least six degrees.
 * @param colors the colours, one per piece or state
 * @param radius the radius of the middle of the line
 * @param width the width of the line
 * @param weights the amount represented by each state when there are more than 24 pieces
 * @returns the paths and colours, empty when there are no pieces
 */
export function ringPieces(
  colors: readonly string[],
  radius: number,
  width: number,
  weights?: readonly number[],
): RoundStroke[] {
  if (colors.length === 0) return [];
  if (weights === undefined && colors.length > 24) throw new Error("Large rings need one weight per state.");
  if (weights !== undefined && weights.length !== colors.length)
    throw new Error("Ring shares need one weight per colour.");
  if (weights?.some((weight) => !Number.isFinite(weight) || weight < 0)) {
    throw new Error("Ring shares must be finite and non-negative.");
  }
  const active = colors.flatMap((color, index) => {
    const weight = weights?.[index];
    return weight === undefined || weight > 0 ? [{ color, weight: weight ?? 1 }] : [];
  });
  if (active.length === 1) {
    return active.flatMap(({ color }) => [{ d: arcPath(radius, 0, 360), color, width }]);
  }
  const gap = (width / radius) * (180 / Math.PI) + 2;
  const available = 360 - active.length * gap;
  // Equal pieces come out the same with or without it; it keeps the smallest share of weighted ones visible.
  const minimum = 6;
  const weightedSpace = available - active.length * minimum;
  const total = active.reduce((sum, piece) => sum + piece.weight, 0);
  let angle = gap / 2;
  return active.map(({ color, weight }) => {
    const sweep = minimum + (weightedSpace * weight) / total;
    const stroke = { d: arcPath(radius, angle, angle + sweep), color, width };
    angle += sweep + gap;
    return stroke;
  });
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
