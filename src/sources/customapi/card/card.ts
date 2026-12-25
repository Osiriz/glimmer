/**
 * Renders the Custom API card into the static template page.
 *
 * The page receives a validated card from the main process and writes every value with textContent / style properties,
 * never as HTML: names and values are third-party data. An address among them stays a text; nothing is loaded from it.
 * The colours come with every card (accent sliders and theme) and are set as CSS custom properties. What it says is in
 * view.ts, where it stands in board.ts.
 */

import { cardPalette } from "../../../sourcekit/cardPalette";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import { createRenderNotifier, el, fitToDisplay, mountTickingCard } from "../../../sourcekit/card/runtime";
import type { MessageCard } from "../../../sourcekit/messageCard";
import { boardOf, planBoard } from "../board";
import type { BlockPlan, CardPlan } from "../board";
import type { CustomapiCard } from "../model";
import { pageView, PLOT_GRID, PLOT_MIDLINE, PLOT_VIEWBOX } from "../view";
import type { CardView, FieldView, PageView } from "../view";

/** How often texts such as "3 h ago" are looked at again. */
const TICK_MS = 20_000;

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
function part(parent: HTMLElement, selector: string): Element {
  const found = parent.querySelector(selector);
  if (!found) throw new Error(`Template part ${selector} is missing.`);
  return found;
}

/**
 * Write a value with its dot.
 * @param target the element for it
 * @param view the value
 */
function writeValue(target: Element, view: FieldView): void {
  const parts: HTMLElement[] = [];
  if (view.dot !== null) {
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.dataset["tone"] = view.dot;
    parts.push(dot);
  }
  if (view.text !== "") {
    const text = document.createElement("span");
    text.className = "value-text";
    text.textContent = view.text;
    parts.push(text);
  }
  target.replaceChildren(...parts);
}

/**
 * The bar of a value.
 * @param view the value
 * @returns the bar
 */
function barElement(view: FieldView): HTMLElement {
  const bar = copyOf("bar");
  bar.dataset["level"] = view.level;
  bar.style.setProperty("--fill", `${view.fill ?? 0}%`);
  return bar;
}

/**
 * The graph of a value.
 * @param view the value
 * @returns the graph
 */
function plotElement(view: FieldView): HTMLElement {
  const plot = copyOf("plot");
  part(plot, ".plot-lines").setAttribute("viewBox", PLOT_VIEWBOX);
  part(plot, ".plot-grid").setAttribute("d", PLOT_GRID);
  part(plot, ".plot-midline").setAttribute("d", PLOT_MIDLINE);
  part(plot, ".plot-line").setAttribute("d", view.graph?.line ?? "");
  [...part(plot, ".axis").children].forEach((label, index) => {
    label.textContent = view.graph?.axis[index] ?? "";
  });
  return plot;
}

/**
 * The rows of a list.
 * @param fields the entries
 * @param block where they stand
 * @returns the list
 */
function rowsElement(fields: readonly FieldView[], block: Extract<BlockPlan, { type: "rows" }>): HTMLElement {
  const list = copyOf("rows");
  list.style.setProperty("--columns", String(block.columns));
  list.style.setProperty("--per-column", String(block.perColumn));
  list.style.setProperty("--row", `${block.rowHeight}px`);
  list.replaceChildren(
    ...fields.slice(0, block.shown).map((view) => {
      const row = copyOf("row");
      part(row, ".row-name").textContent = view.label;
      const line = part(row, ".line");
      if (line instanceof HTMLElement) line.dataset["level"] = view.level;
      writeValue(part(row, ".value"), view);
      if (view.fill !== null) row.append(barElement(view));
      return row;
    }),
  );
  return list;
}

/**
 * Small values side by side.
 * @param fields the values of the card
 * @param block where they stand
 * @returns the boxes
 */
function tilesElement(
  fields: readonly FieldView[],
  block: Extract<BlockPlan, { type: "tiles" }>,
): HTMLElement {
  const tiles = copyOf("tiles");
  tiles.style.setProperty("--columns", String(block.columns));
  for (const { field, span } of block.tiles) {
    const view = fields[field];
    if (!view) continue;
    const tile = copyOf("tile");
    tile.dataset["level"] = view.level;
    tile.style.gridColumn = `span ${span}`;
    part(tile, ".tile-label").textContent = view.label;
    writeValue(part(tile, ".tile-value"), view);
    tiles.append(tile);
  }
  return tiles;
}

/**
 * A value with its name.
 * @param view the value
 * @param block where it stands
 * @returns the element
 */
function namedElement(
  view: FieldView,
  block: Extract<BlockPlan, { type: "figure" | "line" | "prose" }>,
): HTMLElement {
  const element = copyOf(block.type);
  const label = part(element, ".label");
  label.textContent = view.label;
  if (view.label === "") label.remove();
  element.dataset["level"] = view.level;
  switch (block.type) {
    case "line":
      writeValue(part(element, ".value"), view);
      return element;
    case "figure":
      element.toggleAttribute("data-alone", block.alone);
      element.style.setProperty("--size", `${block.size}px`);
      part(element, ".figure-value").textContent = view.text;
      return element;
    case "prose":
      element.style.setProperty("--lines", String(block.lines));
      part(element, ".prose-text").textContent = view.text;
      return element;
  }
}

/**
 * One part of a card.
 * @param fields the values of the card
 * @param block where the part stands
 * @returns the element, null for a value that is not there
 */
function blockElement(fields: readonly FieldView[], block: BlockPlan): HTMLElement | null {
  if (block.type === "rows") return rowsElement(fields, block);
  if (block.type === "tiles") return tilesElement(fields, block);
  const view = fields[block.field];
  if (!view) return null;
  switch (block.type) {
    case "bar":
      return barElement(view);
    case "plot":
      return plotElement(view);
    default:
      return namedElement(view, block);
  }
}

/**
 * One card.
 * @param card its texts
 * @param plan where it stands and what it holds
 * @returns the card
 */
function panelElement(card: CardView, plan: CardPlan): HTMLElement {
  const panel = copyOf("panel");
  panel.style.gridColumn = String(plan.column + 1);
  panel.style.gridRow = `${plan.row + 1} / span ${plan.rowSpan}`;
  panel.style.setProperty("--gap", `${plan.gap}px`);
  part(panel, ".panel-title").textContent = card.title;
  part(panel, ".panel-more").textContent = plan.hidden > 0 ? `+${plan.hidden}` : "";
  if (card.title === "" && plan.hidden === 0) part(panel, ".panel-head").remove();

  const columns = part(panel, ".panel-columns");
  if (card.type === "list" && card.note !== "") {
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = card.note;
    columns.replaceChildren(note);
    return panel;
  }
  const fields = card.type === "list" ? card.rows : card.fields;
  for (const sections of plan.columns) {
    const column = document.createElement("div");
    column.className = "panel-column";
    for (const { blocks } of sections) {
      const section = document.createElement("div");
      section.className = "section";
      for (const block of blocks) {
        const element = blockElement(fields, block);
        if (!element) continue;
        element.style.height = `${block.height}px`;
        section.append(element);
      }
      column.append(section);
    }
    columns.append(column);
  }
  return panel;
}

/** The page on the screen, null while a message is shown. */
let current: PageView | null = null;

/**
 * Write the values and divide the display.
 * @param view the page
 */
function draw(view: PageView): void {
  el("message").hidden = true;
  el("data").hidden = false;
  el("data").toggleAttribute("data-stale", view.stale);
  el("title").textContent = view.title;
  el("badge-text").textContent = view.badge;
  const board = el("board");
  const { room, landscape } = boardOf(window.innerWidth, window.innerHeight);
  const plan = planBoard(view.cards, room, landscape);
  board.style.setProperty("--s", String(plan.scale));
  const grid = document.createElement("div");
  grid.className = "grid";
  grid.style.setProperty("--columns", String(plan.columns));
  grid.style.setProperty("--rows", plan.rows.map((height) => `${height}px`).join(" "));
  view.cards.forEach((card, index) => {
    const place = plan.cards[index];
    if (place) grid.append(panelElement(card, place));
  });
  board.replaceChildren(grid);
}

/**
 * Show a waiting/status/error card.
 * @param card the message card
 */
function showMessage(card: MessageCard): void {
  current = null;
  el("message").dataset["reason"] = card.reason;
  el("message-title").textContent = card.title;
  el("message-detail").textContent = card.detail;
  // The dots say "still trying": only while there is no connection.
  el("message-dots").hidden = card.reason !== "offline";
  el("message").hidden = false;
  el("data").hidden = true;
}

type LiveCard = CustomapiCard & { readonly body: { readonly kind: "data" } };
type MessageOnly = CustomapiCard & { readonly body: MessageCard };

fitToDisplay();
// Before the card is mounted: a resize divides the page anew first and is captured then.
window.addEventListener("resize", () => {
  if (current !== null) draw(current);
});
mountTickingCard<LiveCard | MessageOnly, MessageOnly, { style: CardStyle; page: PageView }>({
  tickMs: TICK_MS,
  notify: createRenderNotifier(400),
  isMessage: (card): card is MessageOnly => card.body.kind === "message",
  showMessage: (card) => {
    applyStyle(card.style);
    showMessage(card.body);
  },
  buildView: (card, now) => ({ style: card.style, page: pageView((card as LiveCard).body, now) }),
  showView: ({ style, page }) => {
    applyStyle(style);
    // New colours only (the colour cycle sends them every second): nothing has to be placed again.
    if (JSON.stringify(page) === JSON.stringify(current)) return;
    current = page;
    draw(page);
  },
});
