/**
 * Puts the sensor cards of a source on its page (LibreHardwareMonitor, Beszel): the cards with a head (CPU, GPU, RAM,
 * Network) and the lists (drives, containers, ...). The page brings the panels (meterPanels.html and its own), the
 * templates (meterTemplates.html), the header, the message and the style sheet (meterCard.css).
 *
 * Every value is written with textContent or a style property, never as HTML. The cards of the layout are moved into the
 * two columns in their order. What a card shows beyond its basic block depends on its height: on the 3.5" container
 * queries decide it, on a larger display planCards (meterPlan.ts) does, and this script applies the plan. Every row of a
 * list is on the page; the rows that do not fit are hidden or removed.
 *
 * The elements of a card with a head are named by its id: `<id>-title`, `-temp`, `-pct`, `-detail`, `-bar`, `-stats`, and,
 * when it has them, `-graph`, `-threads`, `-sub`, `-others`. A list has `<id>-list` and `<id>-count`.
 */

import type { CardStyle } from "../../shared/appearance/cardStyle";
import { displayScale } from "../../shared/display/displayScale";
import { cardPalette } from "../cardPalette";
import type { MessageCard } from "../messageCard";
import { cardsWithRoom, isSmallDisplay, planCards, planRows, plotLimitOf } from "../meterPlan";
import type { RoundMeter } from "../roundMeter";
import type { CardBox, CardPlan } from "../meterPlan";
import { graphFrame } from "../meterView";
import type {
  AxisLabels,
  GraphView,
  ListView,
  MeterBar,
  MeterView,
  RowView,
  StatView,
  SubBarView,
} from "../meterView";
import { showRoundMeter } from "./roundMeter";
import { childElements, createRenderNotifier, el, fitToDisplay, hideOverflow } from "./runtime";

/** What the page shows. */
export interface MeterScreen {
  /** The state of the badge, for the style sheet, and its text. */
  readonly badge: string;
  readonly badgeText: string;
  /** The cards on the screen, in display order. */
  readonly layout: readonly string[];
  /** The cards with a head, by their id. */
  readonly meters: Readonly<Record<string, MeterView>>;
  /** The cards that are a list, by their id. */
  readonly lists: Readonly<Record<string, ListView>>;
  /** What a round display shows instead of all of the above. */
  readonly round: RoundMeter;
}

/** A card of the host: the look, and the values or a message. */
interface HostCard {
  readonly style: CardStyle;
  readonly body: { readonly kind: string };
}

/**
 * An element only some cards have.
 * @param id the id
 * @returns the element, or null
 */
function optional(id: string): HTMLElement | null {
  return document.getElementById(id);
}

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
function showBar(fill: HTMLElement, bar: MeterBar): void {
  fill.style.width = `${bar.percent}%`;
  fill.dataset["level"] = bar.level;
}

/**
 * Write the second bar of a card.
 * @param id the card
 * @param sub the bar, null hides it
 */
function showSub(id: string, sub: SubBarView | null): void {
  const block = optional(`${id}-sub`);
  if (!block) return;
  block.hidden = sub === null;
  if (sub === null) return;
  el(`${id}-sub-label`).textContent = sub.labelText;
  el(`${id}-sub-value`).textContent = sub.valueText;
  showBar(el(`${id}-sub-bar`), sub.bar);
}

/**
 * Write the small figures of a card.
 * @param id the card
 * @param stats the figures, none hides the block
 */
function showStats(id: string, stats: readonly StatView[]): void {
  const box = el(`${id}-stats`);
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
 * @param id the card
 * @param loads the load of every thread in percent
 */
function showThreads(id: string, loads: readonly number[]): void {
  const strip = optional(`${id}-threads`);
  if (!strip) return;
  strip.hidden = loads.length === 0;
  while (strip.children.length < loads.length) strip.append(document.createElement("span"));
  while (strip.children.length > loads.length) strip.lastElementChild?.remove();
  loads.forEach((load, index) => {
    const bar = strip.children[index];
    if (bar instanceof HTMLElement) bar.style.setProperty("--load", `${load}%`);
  });
}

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
function showAxis(axis: Element, labels: AxisLabels): void {
  [...axis.children].forEach((label, index) => {
    label.textContent = labels[index] ?? "";
  });
}

/**
 * Write the graph of a card.
 * @param id the card
 * @param graph the lines and texts, null hides the graph
 */
function showGraph(id: string, graph: GraphView | null): void {
  const block = el(`${id}-graph`);
  block.hidden = graph === null;
  // The card makes room for its graph (meterCard.css): the thread strip and the tiles give way to it.
  block.closest(".panel")?.toggleAttribute("data-graph", graph !== null);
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

/**
 * One row of a list (a drive, a further GPU, a container) from the row template.
 * @param view the row's texts and bar
 * @returns the row element
 */
function entryRow(view: RowView): HTMLElement {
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
  if (view.moreText !== undefined) detail.dataset["more"] = view.moreText;
  row.toggleAttribute("data-alert", view.alert === true);
  showBar(fill, view.bar);
  return row;
}

/**
 * Write a card with a head.
 * @param id the card
 * @param view its texts and bars
 */
function showMeter(id: string, view: MeterView): void {
  el(`${id}-title`).textContent = view.titleText;
  el(`${id}-temp`).textContent = view.tempText;
  const figure = el(`${id}-pct`);
  figure.textContent = view.percentText;
  if (view.unitText === undefined) delete figure.dataset["unit"];
  else figure.dataset["unit"] = view.unitText;
  el(`${id}-detail`).textContent = view.detailText;
  showBar(el(`${id}-bar`), view.bar);
  showSub(id, view.sub);
  showStats(id, view.stats);
  showThreads(id, view.threads);
  showGraph(id, view.graph);
  optional(`${id}-others`)?.replaceChildren(...view.others.map(entryRow));
}

/**
 * The content box of a card in layout pixels (the layout sets it, whatever the card contains).
 * @param panel the card
 * @returns its width and height
 */
function contentBox(panel: HTMLElement): { readonly width: number; readonly height: number } {
  const style = getComputedStyle(panel);
  return {
    width: panel.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
    height: panel.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
  };
}

/**
 * Give a card the blocks and sizes of its plan.
 * @param id the card
 * @param panel its element
 * @param plan what it shows
 */
function applyPlan(id: string, panel: HTMLElement, plan: CardPlan): void {
  panel.style.setProperty("--graph", `${plan.graphHeight}px`);
  panel.style.setProperty("--columns", String(plan.columns));
  panel.style.setProperty("--rows", String(plan.rows));
  const second = panel.querySelector<HTMLElement>(".threads, .sub");
  if (second && !plan.second) second.hidden = true;
  const tiles = [...panel.querySelectorAll<HTMLElement>(".stat")];
  tiles.forEach((tile, index) => (tile.hidden = index >= plan.tiles));
  el(`${id}-stats`).hidden = plan.tiles === 0;
  const others = panel.querySelector<HTMLElement>(".entry-list");
  if (others) {
    others.hidden = plan.others === 0;
    [...others.children].slice(plan.others).forEach((row) => row.remove());
  }
  // The text beside the figure only says what the blocks below do not show: until-m gives way to the second bar,
  // until-l to the tiles, as on the 3.5".
  const detail = el(`${id}-detail`);
  if (detail.classList.contains("until-m")) detail.hidden = plan.second;
  else if (detail.classList.contains("until-l")) detail.hidden = plan.tiles > 0;
}

/** The page of the sensor cards. */
class MeterPage {
  /** The card panels by id (they sit in the stash until the layout puts them in a column). */
  readonly #panels = new Map<string, HTMLElement>(
    [...document.querySelectorAll<HTMLElement>("[data-card]")].map((panel) => [
      panel.dataset["card"] ?? "",
      panel,
    ]),
  );
  #placed = "";

  /** @param points the points of a full history: the graphs are drawn in its box */
  constructor(points: number) {
    const frame = graphFrame(points);
    const template = el<HTMLTemplateElement>("graph");
    for (const block of document.querySelectorAll<HTMLElement>(".panel > .graph")) {
      block.append(template.content.cloneNode(true));
    }
    for (const plot of document.querySelectorAll<SVGSVGElement>(".graph-plot")) {
      plot.setAttribute("viewBox", frame.viewBox);
      plot.querySelector(".graph-grid")?.setAttribute("d", frame.grid);
      plot.querySelector(".graph-midline")?.setAttribute("d", frame.midline);
    }
  }

  /**
   * Put the cards of the layout into the columns, in order: the first half left, the rest right
   * (portrait stacks both columns, so the order is the order on the screen).
   * @param layout the card ids to show
   */
  #place(layout: readonly string[]): void {
    const signature = layout.join(",");
    if (signature === this.#placed) return;
    this.#placed = signature;
    const panels = [...this.#panels.values()];
    const chosen = layout.flatMap((id) => {
      const panel = this.#panels.get(id);
      return panel ? [panel] : [];
    });
    const split = Math.ceil(chosen.length / 2);
    el("column-left").replaceChildren(...chosen.slice(0, split));
    el("column-right").replaceChildren(...chosen.slice(split));
    el("stash").append(...panels.filter((panel) => !chosen.includes(panel)));
    el("status").dataset["columns"] = chosen.length > 1 ? "2" : "1";
    el("status").dataset["cards"] = String(chosen.length);
  }

  /**
   * Arrange the cards: one size of the head for all of them, and in each card the blocks that fit (planCards). The 3.5"
   * has fixed layouts in meterCard.css.
   * @param view the view model
   */
  #arrange(view: MeterScreen): void {
    const { innerWidth, innerHeight } = window;
    const small = isSmallDisplay(innerWidth, innerHeight);
    const status = el("status");
    status.toggleAttribute("data-large", !small);
    const meters: { id: string; panel: HTMLElement; box: CardBox; graph: boolean }[] = [];
    const lists: { panel: HTMLElement; list: HTMLElement; rows: number }[] = [];
    let lowest = Infinity;
    for (const id of view.layout) {
      const panel = this.#panels.get(id);
      if (!panel) continue;
      const meter = view.meters[id];
      if (meter) {
        el(`${id}-detail`).hidden = false;
        // Three or four cards on the 3.5" have no room for a graph.
        if (small && view.layout.length > 2) showGraph(id, null);
      }
      if (small) continue;
      const { width, height } = contentBox(panel);
      lowest = Math.min(lowest, height);
      const list = view.lists[id];
      if (list) lists.push({ panel, list: el(`${id}-list`), rows: list.rows.length });
      if (!meter) continue;
      const { sub, threads, stats, others, graph } = meter;
      meters.push({
        id,
        panel,
        graph: graph !== null,
        box: {
          width,
          height,
          second: threads.length > 0 ? "threads" : sub ? "bar" : null,
          tiles: stats.length,
          extras: stats.filter((stat) => stat.extra).length,
          others: others.length,
        },
      });
    }
    if (small) {
      for (const list of document.querySelectorAll<HTMLElement>(".entry-list")) {
        // A larger display may have hidden the lists before the page was resized.
        list.hidden = false;
        hideOverflow(list, childElements(list));
      }
      return;
    }
    const { zoom } = displayScale(innerWidth, innerHeight);
    const plan = planCards(
      meters.map(({ box }) => box),
      lowest,
      meters.some(({ graph }) => graph),
      plotLimitOf(innerWidth, innerHeight, zoom),
    );
    status.dataset["step"] = plan.step;
    status.toggleAttribute("data-head-only", plan.headOnly);
    for (const { panel, list, rows } of lists) {
      const place = planRows(rows, contentBox(panel), plan.step, view.layout.length === 1);
      [...list.children].slice(place.shown).forEach((row) => row.remove());
      list.style.setProperty("--columns", String(place.columns));
      list.style.setProperty("--zoom", String(place.zoom));
      list.style.setProperty("--row-gap", `${place.gap}px`);
    }
    plan.cards.forEach((card, index) => {
      const meter = meters[index];
      if (!meter) return;
      if (card.graphHeight === 0) showGraph(meter.id, null);
      applyPlan(meter.id, meter.panel, card);
    });
  }

  /**
   * Write the whole live card.
   * @param full the view model with every card of the layout
   */
  showStatus(full: MeterScreen): void {
    const root = document.documentElement;
    root.removeAttribute("data-message");
    el("round").hidden = false;
    // The round view is another page: the normal one is not on the screen and cannot be measured.
    if (root.hasAttribute("data-round")) {
      el("message").hidden = true;
      showRoundMeter(full.round);
      return;
    }
    // A low upright page shows fewer cards: everything below works with those.
    const view = { ...full, layout: cardsWithRoom(full.layout, window.innerWidth, window.innerHeight) };
    el("message").hidden = true;
    el("status").hidden = false;
    el("badge").dataset["state"] = view.badge;
    el("badge-text").textContent = view.badgeText;
    this.#place(view.layout);
    el("status").dataset["cards"] = String(view.layout.length);
    for (const [id, meter] of Object.entries(view.meters)) showMeter(id, meter);
    for (const [id, list] of Object.entries(view.lists)) {
      el(`${id}-count`).textContent = list.countText;
      el(`${id}-list`).replaceChildren(...list.rows.map(entryRow));
    }
    this.#arrange(view);
  }

  /**
   * Show a waiting/status/error card.
   * @param card the message card
   */
  showMessage(card: MessageCard): void {
    document.documentElement.setAttribute("data-message", "");
    el("round").hidden = true;
    el("message").dataset["reason"] = card.reason;
    el("message-title").textContent = card.title;
    el("message-detail").textContent = card.detail;
    // The dots say "still trying": only while waiting for the server.
    el("message-dots").hidden = card.reason !== "offline";
    el("message").hidden = false;
    el("status").hidden = true;
  }
}

/**
 * Show every card the host sends, and draw it again when the size of the page changes.
 * @param points the points of a full history
 * @param screenOf works out what the page shows from a card with values
 */
export function runMeterPage<C extends HostCard>(points: number, screenOf: (card: C) => MeterScreen): void {
  fitToDisplay();
  const page = new MeterPage(points);
  const notifyRendered = createRenderNotifier(400);
  let last: MeterScreen | null = null;
  window.templateBridge.onCard((raw) => {
    // Checked by the host before it was sent.
    const card = raw as C;
    applyStyle(card.style);
    last = card.body.kind === "message" ? null : screenOf(card);
    if (last) page.showStatus(last);
    else page.showMessage(card.body as MessageCard);
    notifyRendered();
  });
  // A resize (orientation change) re-lays out the page: decide again what fits and capture.
  window.addEventListener("resize", () => {
    if (last) page.showStatus(last);
    notifyRendered();
  });
}
