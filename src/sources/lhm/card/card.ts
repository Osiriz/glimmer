/**
 * Renders the LibreHardwareMonitor card into the static template page.
 *
 * The page receives a validated card from the main process and writes every
 * value with textContent / style properties — never as HTML. The colours come
 * with every card (accent slider and theme) and are set as CSS custom
 * properties. The cards of the layout are moved into the two columns in their order.
 * What a card shows beyond its basic block depends on its height and is decided by
 * container queries in card.css; this script writes all of it. Every drive (and every
 * further GPU or network adapter) gets a row; the rows that do not fit are hidden after layout.
 * Whether a card has room for its history graph depends on the display, so it is decided here.
 */

import { cardPalette } from "../../../sourcekit/cardPalette";
import {
  LHM_GRAPH_GRID,
  LHM_GRAPH_MIDLINE,
  LHM_GRAPH_VIEWBOX,
  buildLhmStatusView,
  lhmGraphFits,
  lhmRoomyDisplay,
} from "../view";
import type {
  LhmBarView,
  LhmAxisLabels,
  LhmGraphView,
  LhmMeterView,
  LhmRowView,
  LhmStatView,
  LhmStatusView,
  LhmSubBarView,
} from "../view";
import type { LhmCard, LhmCardId } from "../model";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import { createRenderNotifier, el, fitToDisplay } from "../../../sourcekit/card/runtime";
import { displayScale } from "../../../shared/display/displayScale";

/**
 * Apply the accent colour and the theme.
 * @param style the slider position and theme of the card
 */
function applyStyle(style: CardStyle): void {
  const root = document.documentElement;
  root.dataset["theme"] = style.theme;
  for (const [name, value] of Object.entries(cardPalette(style))) root.style.setProperty(name, value);
}

/**
 * Write a usage bar.
 * @param fill the bar's fill element
 * @param bar the fill width and colour level
 */
function showBar(fill: HTMLElement, bar: LhmBarView): void {
  fill.style.width = `${bar.percent}%`;
  fill.dataset["level"] = bar.level;
}

/**
 * Write one of the CPU, GPU, RAM and Network cards.
 * @param prefix the element id prefix ("cpu", "gpu", "ram" or "network")
 * @param view the card's texts and bar
 */
function showMeter(prefix: string, view: LhmMeterView): void {
  el(`${prefix}-title`).textContent = view.titleText;
  el(`${prefix}-temp`).textContent = view.tempText;
  el(`${prefix}-pct`).textContent = view.percentText;
  el(`${prefix}-detail`).textContent = view.detailText;
  showBar(el(`${prefix}-bar`), view.bar);
}

/**
 * Write the second bar of a card.
 * @param prefix the element id prefix ("gpu" or "ram")
 * @param sub the bar, null hides it
 */
function showSub(prefix: string, sub: LhmSubBarView | null): void {
  el(`${prefix}-sub`).hidden = sub === null;
  if (sub === null) return;
  el(`${prefix}-sub-label`).textContent = sub.labelText;
  el(`${prefix}-sub-value`).textContent = sub.valueText;
  showBar(el(`${prefix}-sub-bar`), sub.bar);
}

/**
 * Write the small figures of a card.
 * @param prefix the element id prefix ("cpu", "gpu", "ram" or "network")
 * @param stats the figures, none hides the block
 */
function showStats(prefix: string, stats: readonly LhmStatView[]): void {
  const box = el(`${prefix}-stats`);
  box.hidden = stats.length === 0;
  const template = el<HTMLTemplateElement>("stat");
  box.replaceChildren(
    ...stats.map((stat) => {
      const tile = template.content.firstElementChild?.cloneNode(true);
      if (!(tile instanceof HTMLElement)) throw new Error("Template #stat is empty.");
      const label = tile.querySelector<HTMLElement>(".stat-label");
      const value = tile.querySelector<HTMLElement>(".stat-value");
      if (!label || !value) throw new Error("Template #stat is incomplete.");
      label.textContent = stat.labelText;
      value.textContent = stat.valueText;
      tile.toggleAttribute("data-extra", stat.extra === true);
      return tile;
    }),
  );
}

/**
 * Write the load strip of the CPU: one bar per logical thread.
 * @param loads the load of every thread in percent
 */
function showThreads(loads: readonly number[]): void {
  const strip = el("cpu-threads");
  strip.hidden = loads.length === 0;
  while (strip.children.length < loads.length) strip.append(document.createElement("span"));
  while (strip.children.length > loads.length) strip.lastElementChild?.remove();
  loads.forEach((load, index) => {
    const bar = strip.children[index];
    if (bar instanceof HTMLElement) bar.style.setProperty("--load", `${load}%`);
  });
}

/** The cards that can draw a graph: each has a placeholder block in index.html that gets the markup of #graph. */
const GRAPH_CARDS = ["cpu", "gpu", "ram", "network"] as const;

/**
 * A part of a graph block.
 * @param block the block of a card
 * @param selector the CSS selector of the part
 * @returns the element
 * @throws Error when the block lacks the part
 */
function graphPart(block: HTMLElement, selector: string): Element {
  const part = block.querySelector(selector);
  if (!part) throw new Error(`Graph element ${selector} is missing.`);
  return part;
}

/**
 * Write the labels of an axis.
 * @param axis the axis element with its three labels
 * @param labels the texts, top to bottom
 */
function showAxis(axis: Element, labels: LhmAxisLabels): void {
  [...axis.children].forEach((label, index) => {
    label.textContent = labels[index] ?? "";
  });
}

/**
 * The height of a card's content box in layout pixels (the cards share the height, whatever they contain).
 * @param panel the card
 * @returns the height, 0 for a card that is not on the screen
 */
function contentHeight(panel: Element): number {
  const style = getComputedStyle(panel);
  return panel.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
}

/**
 * Write the graph of a card.
 * @param prefix the element id prefix of the card ("cpu", "gpu", "ram" or "network")
 * @param data the lines and texts, null hides the graph
 * @param cards how many cards are on the screen
 */
function showGraph(prefix: string, data: LhmGraphView | null, cards: number): void {
  const block = el(`${prefix}-graph`);
  const panel = block.closest(".panel");
  const { zoom } = displayScale(window.innerWidth, window.innerHeight);
  const graph = panel && lhmGraphFits(cards, zoom, contentHeight(panel)) ? data : null;
  block.hidden = graph === null;
  // The card makes room for its graph (card.css): the thread strip and the tiles give way to it.
  panel?.toggleAttribute("data-graph", graph !== null);
  if (graph === null) return;
  graphPart(block, ".graph-load").setAttribute("d", graph.primaryPath);
  graphPart(block, ".graph-temp").setAttribute("d", graph.secondaryPath);
  const labels = block.querySelectorAll(".legend-text");
  if (labels[0]) labels[0].textContent = graph.primaryLabel;
  if (labels[1]) labels[1].textContent = graph.secondaryLabel;
  showAxis(graphPart(block, ".axis--load"), graph.primaryAxis);
  showAxis(graphPart(block, ".axis--temp"), graph.secondaryAxis);
  // The second line, its key and its axis only when it has a value.
  for (const part of [".legend-item--second", ".axis--temp"]) {
    (graphPart(block, part) as HTMLElement).hidden = !graph.hasSecondary;
  }
  graphPart(block, ".graph-span").textContent = graph.spanText;
}

// The graph of every card that has one, from the template; its view box and grid come from the view model,
// which places the points in it.
const graphTemplate = el<HTMLTemplateElement>("graph");
for (const prefix of GRAPH_CARDS) el(`${prefix}-graph`).append(graphTemplate.content.cloneNode(true));
for (const plot of document.querySelectorAll<SVGSVGElement>(".graph-plot")) {
  plot.setAttribute("viewBox", LHM_GRAPH_VIEWBOX);
  plot.querySelector(".graph-grid")?.setAttribute("d", LHM_GRAPH_GRID);
  plot.querySelector(".graph-midline")?.setAttribute("d", LHM_GRAPH_MIDLINE);
}

/**
 * One row of a list (a drive, a further GPU or a further network adapter) from the row template.
 * @param view the row's texts and bar
 * @returns the row element
 */
function entryRow(view: LhmRowView): HTMLElement {
  const template = el<HTMLTemplateElement>("entry-row");
  const row = template.content.firstElementChild?.cloneNode(true);
  if (!(row instanceof HTMLElement)) throw new Error("Template #entry-row is empty.");
  const name = row.querySelector<HTMLElement>(".entry-name");
  const temp = row.querySelector<HTMLElement>(".entry-temp");
  const detail = row.querySelector<HTMLElement>(".entry-detail");
  const fill = row.querySelector<HTMLElement>(".bar-fill");
  if (!name || !temp || !detail || !fill) throw new Error("Template #entry-row is incomplete.");
  name.textContent = view.nameText;
  temp.textContent = view.tempText;
  detail.textContent = view.detailText;
  showBar(fill, view.bar);
  return row;
}

/** The ids of the lists whose rows are hidden when they do not fit. */
const ENTRY_LISTS = ["drive-list", "gpu-others", "network-others"] as const;

/** Hide the rows that end below their list box (all rows are shown first). */
function fitEntries(): void {
  for (const id of ENTRY_LISTS) {
    const list = el(id);
    const rows = [...list.children].filter((row): row is HTMLElement => row instanceof HTMLElement);
    for (const row of rows) row.hidden = false;
    const limit = list.clientHeight;
    let overflow = false;
    for (const row of rows) {
      // Once one row does not fit, the following ones are hidden too (no gaps in the list).
      overflow ||= row.offsetTop + row.offsetHeight > limit;
      row.hidden = overflow;
    }
  }
}

/** The card panels by id (they sit in the stash until the layout puts them in a column). */
const panels = new Map<string, HTMLElement>(
  [...document.querySelectorAll<HTMLElement>("[data-card]")].map((panel) => [
    panel.dataset["card"] ?? "",
    panel,
  ]),
);
let placedLayout = "";

/**
 * Put the cards of the layout into the columns, in order: the first half left, the rest right
 * (portrait stacks both columns, so the order is the order on the screen).
 * @param layout the card ids to show
 */
function placeCards(layout: readonly LhmCardId[]): void {
  const signature = layout.join(",");
  if (signature === placedLayout) return;
  placedLayout = signature;
  const chosen = layout.flatMap((id) => {
    const panel = panels.get(id);
    return panel ? [panel] : [];
  });
  const split = Math.ceil(chosen.length / 2);
  el("column-left").replaceChildren(...chosen.slice(0, split));
  el("column-right").replaceChildren(...chosen.slice(split));
  el("stash").append(...[...panels.values()].filter((panel) => !chosen.includes(panel)));
  el("status").dataset["columns"] = chosen.length > 1 ? "2" : "1";
}

/**
 * Write the whole live card.
 * @param view the view model
 */
function showStatus(view: LhmStatusView): void {
  el("message").hidden = true;
  el("status").hidden = false;
  el("badge").dataset["state"] = view.badge;
  el("badge-text").textContent = view.badgeText;
  placeCards(view.layout);
  const cards = view.layout.length;
  el("status").dataset["cards"] = String(cards);
  el("status").toggleAttribute("data-roomy", lhmRoomyDisplay(window.innerWidth, window.innerHeight));
  showMeter("cpu", view.cpu);
  showStats("cpu", view.cpu.stats);
  showThreads(view.cpu.threads);
  showGraph("cpu", view.cpu.graph, cards);
  showMeter("gpu", view.gpu);
  showSub("gpu", view.gpu.sub);
  showStats("gpu", view.gpu.stats);
  showGraph("gpu", view.gpu.graph, cards);
  el("gpu-others").replaceChildren(...view.gpu.others.map(entryRow));
  showMeter("ram", view.ram);
  showSub("ram", view.ram.sub);
  showStats("ram", view.ram.stats);
  showGraph("ram", view.ram.graph, cards);
  showMeter("network", view.network);
  showStats("network", view.network.stats);
  showGraph("network", view.network.graph, cards);
  el("network-others").replaceChildren(...view.network.others.map(entryRow));
  el("drives-count").textContent = view.drivesCountText;
  el("drive-list").replaceChildren(...view.drives.map(entryRow));
  fitEntries();
}

/**
 * Show a waiting/status/error card.
 * @param card the message card
 */
function showMessage(card: Extract<LhmCard["body"], { kind: "message" }>): void {
  el("message").dataset["reason"] = card.reason;
  el("message-title").textContent = card.title;
  el("message-detail").textContent = card.detail;
  // The dots say "still trying": only while waiting for the server.
  el("message-dots").hidden = card.reason !== "offline";
  el("message").hidden = false;
  el("status").hidden = true;
}

fitToDisplay();
const notifyRendered = createRenderNotifier(400);
let lastStatus: LhmStatusView | null = null;

window.templateBridge.onCard((raw) => {
  const card = raw as LhmCard;
  applyStyle(card.style);
  lastStatus = card.body.kind === "message" ? null : buildLhmStatusView(card.body, card.layout);
  if (card.body.kind === "message") showMessage(card.body);
  else if (lastStatus) showStatus(lastStatus);
  notifyRendered();
});

// A resize (orientation change) re-lays out the page: decide again what fits and capture.
window.addEventListener("resize", () => {
  if (lastStatus) showStatus(lastStatus);
  notifyRendered();
});
