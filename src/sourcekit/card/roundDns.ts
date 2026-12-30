/** Writes the shared DNS statistics round view into its fixed template. */

import type { RoundDnsView } from "../roundDns";
import { drawStrokes } from "./roundDraw";
import { el } from "./runtime";

/**
 * Look up a required SVG element in the fixed card template.
 * @param id the SVG element id
 * @param type the expected SVG element constructor
 * @returns the matching SVG element
 * @throws Error when the template element is missing or not SVG
 */
function svgElement<T extends SVGElement>(id: string, type: { new (): T }): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`Template SVG element #${id} is missing.`);
  return found;
}

/**
 * Show a DNS round view using only text, SVG attributes and style properties.
 * @param view the pure round view model
 */
export function showRoundDns(view: RoundDnsView): void {
  el("round-title-accent").textContent = view.titleAccent;
  el("round-title-rest").textContent = view.titleRest;
  const percent = view.percentText;
  el("round-percent-number").textContent = percent.replace(/%$/, "");
  el("round-percent-unit").hidden = !percent.endsWith("%");
  el("round-state").textContent = view.stateText;
  el("round-state").dataset["state"] = view.state;
  el("round-state").toggleAttribute("data-stale", view.stale);
  el("round-count").textContent = view.countText;
  drawStrokes(svgElement("round-ring", SVGGElement), view.rings);
  const graph = svgElement("round-graph", SVGSVGElement);
  graph.toggleAttribute("hidden", view.totalLine === "");
  for (const [id, d, color, area] of [
    ["round-total-area", view.totalArea, view.totalColor, true],
    ["round-blocked-area", view.blockedArea, view.blockedColor, true],
    ["round-total-line", view.totalLine, view.totalColor, false],
    ["round-blocked-line", view.blockedLine, view.blockedColor, false],
  ] as const) {
    const path = svgElement(id, SVGPathElement);
    path.setAttribute("d", d);
    path.style.fill = area ? color : "none";
    path.style.fillOpacity = area ? "0.16" : "1";
    path.style.stroke = area ? "none" : color;
    path.style.strokeWidth = area ? "0" : "3";
    path.style.strokeLinejoin = "round";
  }
}
