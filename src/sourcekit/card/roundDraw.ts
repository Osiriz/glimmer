/** Writes the strokes of a round view into an SVG element of the page; the geometry is in `sourcekit/roundShapes.ts`. */

import type { RoundStroke } from "../roundShapes";

/**
 * Make an SVG element show exactly these strokes; its paths are reused.
 * @param svg the `<svg>` or `<g>` of the page
 * @param strokes what to draw, in painting order
 */
export function drawStrokes(svg: Element, strokes: readonly RoundStroke[]): void {
  while (svg.children.length > strokes.length) svg.lastElementChild?.remove();
  strokes.forEach((stroke, index) => {
    let path = svg.children[index] as SVGPathElement | undefined;
    if (!path) {
      path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      svg.append(path);
    }
    path.setAttribute("d", stroke.d);
    path.style.stroke = stroke.color;
    path.style.strokeWidth = String(stroke.width);
  });
}
