/**
 * Renders the Pi-hole status card into the static template page.
 *
 * The page receives a validated card from the main process and writes every value with
 * textContent / attributes — never as HTML. The clock and the time axis of the graph are
 * evaluated on a slow timer while the status card is shown; the main process captures the page
 * only when its content actually changed.
 */

import { PLACEHOLDER } from "../../../sourcekit/format";
import { GRAPH_HEIGHT, GRAPH_WIDTH } from "../../../sourcekit/queryGraph";
import { buildStatusView } from "../view";
import { showRoundDns } from "../../../sourcekit/card/roundDns";
import type { GraphView, RowView, StatusView, TileView } from "../view";
import type { PiholeCard } from "../model";
import {
  createRenderNotifier,
  el,
  fitToDisplay,
  hideOverflowByHeight,
  mountTickingCard,
  setRoundMessage,
} from "../../../sourcekit/card/runtime";

/** How often the clock and the axis are re-evaluated (their text changes once a minute at most). */
const TICK_MS = 30_000;

/**
 * Write one key figure.
 * @param prefix the element id prefix ("total", "blocked", "percent" or "domains")
 * @param view the tile's texts
 */
function showTile(prefix: string, view: TileView): void {
  el(`${prefix}-value`).textContent = view.valueText;
  el(`${prefix}-foot-left`).textContent = view.footLeft;
  el(`${prefix}-foot-right`).textContent = view.footRight;
}

/**
 * Write the lines of the graph, or hide the graph when Pi-hole sent no history.
 * @param view the graph view, null when there is none
 */
function showGraph(view: GraphView | null): void {
  el("graph-plot").hidden = view === null;
  el("graph-axis").hidden = view === null;
  el("peak").textContent = view?.peakText ?? "No history";
  if (view === null) return;
  el("total-line").setAttribute("points", view.totalLine);
  el("total-area").setAttribute("d", view.totalArea);
  el("blocked-line").setAttribute("points", view.blockedLine);
  el("blocked-area").setAttribute("d", view.blockedArea);
  const dot = el("peak-dot");
  // The attribute is hidden through the page's [hidden] rule, which also works on SVG elements.
  dot.toggleAttribute("hidden", view.peak === null);
  // A tall plot stretches the circle of the SVG: there the style sheet shows this round mark instead.
  const mark = el("peak-mark");
  mark.hidden = view.peak === null;
  if (view.peak) {
    dot.setAttribute("cx", String(view.peak.x));
    dot.setAttribute("cy", String(view.peak.y));
    mark.style.left = `${(view.peak.x / GRAPH_WIDTH) * 100}%`;
    mark.style.top = `${(view.peak.y / GRAPH_HEIGHT) * 100}%`;
  }
  for (const [index, label] of view.axis.entries()) el(`axis-${index}`).textContent = label;
}

/**
 * Fill one top list.
 * @param id the id of the list element
 * @param rows the rows (none shows a placeholder row)
 */
function showList(id: string, rows: readonly RowView[]): void {
  const shown = rows.length > 0 ? rows : [{ label: PLACEHOLDER, countText: "" }];
  el(id).replaceChildren(
    ...shown.map((row) => {
      const item = document.createElement("li");
      item.className = "row";
      if (rows.length === 0) item.dataset["empty"] = "";
      const label = document.createElement("span");
      label.className = "row-label";
      label.textContent = row.label;
      const count = document.createElement("span");
      count.className = "row-count mono";
      count.textContent = row.countText;
      item.append(label, count);
      return item;
    }),
  );
}

/** Fit the three top lists and let the domain lists name how many entries they show. */
function fitLists(): void {
  const lists = document.querySelector<HTMLElement>(".lists");
  lists?.style.removeProperty("--pitch");
  for (const name of ["blocked", "permitted"]) {
    const shown = hideOverflowByHeight(el(`list-${name}`));
    const empty = el(`list-${name}`).querySelector("[data-empty]") !== null;
    el(`unit-${name}`).textContent = empty ? "" : `Top ${shown}`;
  }
  hideOverflowByHeight(el("list-clients"));
  // A list with many rows has lower ones: the others follow it, so that the rows stay on common lines.
  const heights = [...document.querySelectorAll<HTMLElement>(".row:not([hidden])")]
    .map((row) => Number.parseFloat(getComputedStyle(row).height))
    .filter((height) => height > 0);
  if (heights.length > 0) lists?.style.setProperty("--pitch", `${Math.min(...heights)}px`);
}

/**
 * Write the whole status card.
 * @param view the view model
 */
function showStatus(view: StatusView): void {
  setRoundMessage(false);
  el("message").hidden = true;
  el("status").hidden = false;
  showRoundDns(view.round);

  el("badge").dataset["state"] = view.badge.state;
  el("badge-text").textContent = view.badge.text;
  el("stale").hidden = !view.stale;
  el("dns").textContent = view.dnsText;
  el("clock").textContent = view.clockText;

  showTile("total", view.total);
  showTile("blocked", view.blocked);
  showTile("percent", view.percent);
  showTile("domains", view.domains);
  showGraph(view.graph);
  showList("list-blocked", view.topBlocked);
  showList("list-permitted", view.topPermitted);
  showList("list-clients", view.topClients);
  fitLists();
}

/**
 * Show a status/error card.
 * @param card the message card
 */
function showMessage(card: Extract<PiholeCard, { kind: "message" }>): void {
  setRoundMessage(true);
  el("message-title").textContent = card.title;
  el("message-detail").textContent = card.detail;
  el("message").hidden = false;
  el("status").hidden = true;
}

fitToDisplay();

const notifyRendered = createRenderNotifier(400);

mountTickingCard<PiholeCard, Extract<PiholeCard, { kind: "message" }>, StatusView>({
  tickMs: TICK_MS,
  notify: notifyRendered,
  isMessage: (card): card is Extract<PiholeCard, { kind: "message" }> => card.kind === "message",
  showMessage,
  buildView: buildStatusView,
  showView: showStatus,
});

// A resize re-lays out the page: fit the lists again (mountTickingCard reports the repaint).
window.addEventListener("resize", () => {
  if (!el("status").hidden) fitLists();
});
