/**
 * Renders the Uptime Kuma card into the static template page.
 *
 * The page receives a validated card from the main process and writes every value with
 * textContent / style properties — never as HTML (the names of the monitors are third-party data). The
 * colours come with every card (accent sliders and theme) and are set as CSS custom properties.
 * What it says and how it divides the display is decided in view.ts; a monitor without room is left out as a whole.
 */

import { cardPalette } from "../../../sourcekit/cardPalette";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import { drawStrokes } from "../../../sourcekit/card/roundDraw";
import { createRenderNotifier, el, fitToDisplay, setRoundMessage } from "../../../sourcekit/card/runtime";
import { stripCells } from "../../../sourcekit/strip";
import type { Monitor, UptimekumaCard, UptimekumaStatus } from "../model";
import { boardLayout, buildRoundStatus, moreText, statusView, stripView } from "../view";
import type { CellView, MonitorView, RoundMonitorLine, TileView } from "../view";

/**
 * Apply the accent colours and the theme.
 * @param style the slider positions and theme of the card
 */
function applyStyle(style: CardStyle): void {
  const root = document.documentElement;
  root.dataset["theme"] = style.theme;
  for (const [name, value] of Object.entries(cardPalette(style))) root.style.setProperty(name, value);
}

/**
 * A length of a computed style.
 * @param value the value, for example "12px"
 * @returns the number of pixels, 0 for anything else
 */
function pixels(value: string): number {
  return Number.parseFloat(value) || 0;
}

/**
 * A new element from a template.
 * @param id the id of the template
 * @returns the element
 */
function copyOf(id: string): HTMLElement {
  const copy = el<HTMLTemplateElement>(id).content.firstElementChild?.cloneNode(true);
  if (!(copy instanceof HTMLElement)) throw new Error(`Template #${id} is empty.`);
  return copy;
}

/**
 * A part of a template.
 * @param parent the element made from it
 * @param selector the class of the part
 * @returns the part
 */
function part(parent: HTMLElement, selector: string): HTMLElement {
  const found = parent.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`Template part ${selector} is missing.`);
  return found;
}

/**
 * One measurement.
 * @param view its texts and its bar
 * @returns the tile
 */
function tileElement(view: TileView): HTMLElement {
  const tile = copyOf("tile");
  tile.dataset["tone"] = view.tone;
  part(tile, ".tile-label").textContent = view.label;
  part(tile, ".tile-figure").textContent = view.figure;
  part(tile, ".tile-note").textContent = view.note;
  part(tile, ".bar-fill").style.setProperty("--fill", `${view.fill}%`);
  return tile;
}

/**
 * One monitor, still without its checks.
 * @param view its texts
 * @returns the row
 */
function monitorElement(view: MonitorView): HTMLElement {
  const row = copyOf("monitor");
  row.dataset["state"] = view.state;
  row.dataset["tone"] = view.tone;
  part(row, ".monitor-name").textContent = view.name;
  part(row, ".monitor-main").textContent = view.main;
  part(row, ".monitor-side").textContent = view.side;
  return row;
}

/**
 * One cell of a strip.
 * @param view its state and height
 * @returns the cell
 */
function cellElement(view: CellView): HTMLElement {
  const cell = document.createElement("span");
  cell.className = "cell";
  cell.dataset["state"] = view.state;
  cell.style.setProperty("--fill", `${view.fill}%`);
  return cell;
}

/**
 * Draw the latest checks of a monitor, as many as its strip is wide.
 * @param row the monitor on the page
 * @param monitor the monitor
 */
function drawStrip(row: HTMLElement, monitor: Monitor): void {
  const zoom = pixels(document.documentElement.style.zoom) || 1;
  const strip = part(row, ".strip");
  const { count, gap } = stripCells(pixels(getComputedStyle(strip).width), zoom);
  const view = stripView(monitor.checks, count);
  strip.style.setProperty("--cell-gap", `${gap}px`);
  strip.replaceChildren(...view.cells.map(cellElement));
  part(row, ".strip-checks").textContent = view.checks;
  part(row, ".strip-peak").textContent = view.peak;
}

/**
 * Draw one line of the round list.
 * @param view the monitor or summary line
 * @returns the rendered line
 */
function roundLine(view: RoundMonitorLine): HTMLElement {
  const line = copyOf("round-monitor");
  line.dataset["tone"] = view.tone;
  line.dataset["kind"] = view.kind;
  part(line, ".round-name").textContent = view.name;
  part(line, ".round-state").textContent = view.state;
  part(line, ".round-dot").hidden = view.kind !== "monitor";
  return line;
}

/**
 * Write the compact round view without measuring any of the normal card.
 * @param status the monitors and counts
 */
function drawRoundStatus(status: UptimekumaStatus): void {
  const view = buildRoundStatus(status);
  drawStrokes(el("round-ring"), view.strokes);
  el("round-count").textContent = `${view.up}/${view.total}`;
  el("round-caption").textContent = view.caption;
  el("round-caption").dataset["tone"] = view.captionTone;
  el("round-uptime").textContent = view.uptime;
  el("round-uptime").dataset["tone"] = view.uptimeTone;
  el("round-lines").replaceChildren(...view.lines.map(roundLine));
}

/**
 * Write the monitors and divide the display.
 * @param status the monitors
 */
function draw(status: UptimekumaStatus): void {
  const view = statusView(status);
  el("badge").dataset["tone"] = view.badge.tone;
  el("badge-text").textContent = view.badge.text;

  const board = el("board");
  const more = el("more");
  // The board is measured with the room of the last line.
  more.hidden = true;
  const layout = boardLayout(
    { width: board.clientWidth, height: board.clientHeight, gap: pixels(getComputedStyle(board).rowGap) },
    window.innerWidth >= window.innerHeight * 1.25,
    status,
  );
  more.textContent = moreText(status, layout.shown);
  more.hidden = !layout.more;

  board.dataset["tiles"] = layout.tiles;
  board.style.setProperty("--tiles", `${layout.tilesSize}px`);
  const tiles = el("tiles");
  tiles.style.setProperty("--chars", String(Math.max(...view.tiles.map(({ figure }) => figure.length))));
  tiles.replaceChildren(...view.tiles.map(tileElement));

  const list = el("monitors");
  list.dataset["form"] = layout.form;
  list.style.setProperty("--scale", String(layout.scale));
  list.style.setProperty("--columns", String(layout.columns));
  list.style.setProperty("--rows", String(layout.rows));
  const rows = view.monitors.slice(0, layout.shown).map(monitorElement);
  const [first] = rows;
  if (first !== undefined) first.style.gridColumn = `span ${layout.span}`;
  list.replaceChildren(...rows);
  status.monitors.slice(0, layout.shown).forEach((monitor, index) => {
    const row = rows[index];
    if (row !== undefined) drawStrip(row, monitor);
  });
}

fitToDisplay();
const notifyRendered = createRenderNotifier(400);

/** The monitors on the screen, null while a message is shown. */
let current: UptimekumaStatus | null = null;

/**
 * Show the monitors. The same ones (new colours, sent every second by the colour cycle) are not drawn again.
 * @param status the monitors
 */
function showStatus(status: UptimekumaStatus): void {
  setRoundMessage(false);
  if (document.documentElement.hasAttribute("data-round")) {
    if (JSON.stringify(status) === JSON.stringify(current)) return;
    current = status;
    drawRoundStatus(status);
    return;
  }
  el("message").hidden = true;
  el("status").hidden = false;
  if (JSON.stringify(status) === JSON.stringify(current)) return;
  current = status;
  draw(status);
}

/**
 * Show a waiting/status/error card.
 * @param card the message card
 */
function showMessage(card: Extract<UptimekumaCard["body"], { kind: "message" }>): void {
  current = null;
  setRoundMessage(true);
  el("message").dataset["reason"] = card.reason;
  el("message-title").textContent = card.title;
  el("message-detail").textContent = card.detail;
  // The dots say "still trying": only while there is no connection.
  el("message-dots").hidden = card.reason !== "offline";
  el("message").hidden = false;
  el("status").hidden = true;
}

window.templateBridge.onCard((raw) => {
  const card = raw as UptimekumaCard;
  applyStyle(card.style);
  if (card.body.kind === "message") showMessage(card.body);
  else showStatus(card.body);
  notifyRendered();
});

// A resize (orientation change) divides the page anew and is captured.
window.addEventListener("resize", () => {
  if (current !== null) {
    if (document.documentElement.hasAttribute("data-round")) drawRoundStatus(current);
    else {
      el("message").hidden = true;
      el("status").hidden = false;
      draw(current);
    }
  }
  notifyRendered();
});
