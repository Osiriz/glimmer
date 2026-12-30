/** Writes the round view of a sensor card into the page (meterRound.html); what it shows is in `sourcekit/roundMeter.ts`. */

import { ROUND_METER_COLORS, areaPath, roundMeterStrokes, roundRowTop } from "../roundMeter";
import type { RoundMeter, RoundValue } from "../roundMeter";
import { drawStrokes } from "./roundDraw";
import { el } from "./runtime";

/**
 * Write a line of text; an empty one is left out.
 * @param id the element
 * @param text the text
 */
function line(id: string, text: string): void {
  const element = el(id);
  element.textContent = text;
  element.hidden = text === "";
}

/**
 * Write a percentage with its sign; an unknown one is left out.
 * @param element the element with the number and the sign
 * @param percent the value
 */
function percentage(element: HTMLElement, percent: number | null): void {
  element.hidden = percent === null;
  const number = element.firstElementChild;
  if (number) number.textContent = percent === null ? "" : String(Math.round(percent));
}

/**
 * Write one row of the overview.
 * @param index the row
 * @param value what it shows, undefined hides it
 * @param top where it stands
 */
function showRow(index: number, value: RoundValue | undefined, top: number): void {
  const row = el(`round-row-${index}`);
  row.hidden = value === undefined;
  if (!value) return;
  row.style.top = `${top}px`;
  row.style.setProperty("--ring", ROUND_METER_COLORS[index] ?? ROUND_METER_COLORS[0]);
  row.toggleAttribute("data-alert", value.alert === true);
  const [name, note] = [row.querySelector(".round-name"), row.querySelector(".round-note")];
  const figure = row.querySelector<HTMLElement>(".round-figure");
  if (name) name.textContent = value.name;
  if (note) note.textContent = value.note;
  if (figure) percentage(figure, value.percent);
}

/**
 * Show a round view.
 * @param meter the view
 */
export function showRoundMeter(meter: RoundMeter): void {
  const single = meter.kind === "single" ? meter : null;
  const overview = meter.kind === "overview" ? meter : null;
  el("round").dataset["view"] = meter.kind;
  el("round").toggleAttribute("data-compact", overview !== null && overview.issuesText !== "");
  drawStrokes(el("round-rings"), roundMeterStrokes(meter));
  const rows = overview?.rows ?? [];
  for (let index = 0; index < ROUND_METER_COLORS.length; index += 1) {
    showRow(index, rows[index], roundRowTop(index, rows.length, Boolean(overview?.issuesText)));
  }
  line("round-issues", overview?.issuesText ?? "");
  line("round-title", single?.name ?? "");
  line("round-temp", single?.tempText ?? "");
  line("round-clock", single?.clockText ?? "");
  line("round-state", meter.stateText);
  percentage(el("round-pct"), single?.percent ?? null);
  const graph = single?.graph ?? null;
  // An SVG element has no `hidden` property: the attribute does it.
  el("round-graph").toggleAttribute("hidden", graph === null);
  if (!graph) return;
  el("round-graph").setAttribute("viewBox", graph.viewBox);
  el("round-area").setAttribute("d", areaPath(graph.load));
  el("round-load").setAttribute("d", graph.load);
  el("round-heat").setAttribute("d", graph.temp);
}
