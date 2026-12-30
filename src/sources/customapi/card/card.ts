/**
 * Renders the Custom API card into the static template page.
 *
 * The page receives a validated card from the main process and writes every value with textContent / style properties,
 * never as HTML: names and values are third-party data. An address among them stays a text; nothing is loaded from it.
 * The colours come with every card (accent sliders and theme) and are set as CSS custom properties. What it says is in
 * view.ts, where it stands in board.ts and boardCard.ts.
 */

import { cardPalette } from "../../../sourcekit/cardPalette";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import {
  createRenderNotifier,
  el,
  fitToDisplay,
  mountTickingCard,
  setRoundMessage,
} from "../../../sourcekit/card/runtime";
import type { MessageCard } from "../../../sourcekit/messageCard";
import { stripCells } from "../../../sourcekit/strip";
import { boardOf, planBoard } from "../board";
import type { CardPlan } from "../boardCard";
import { hasOwnBars } from "../boardLists";
import type { BlockPlan } from "../boardPlan";
import type { CustomapiCard, HistoryTrack } from "../model";
import { planRound } from "../roundBoard";
import { historyCells, litSegments, segmentsIn } from "../cells";
import { chartScale } from "../numbers";
import { pageView, PLOT_GRID, PLOT_MIDLINE, PLOT_VIEWBOX } from "../view";
import type { CardView, EntriesView, EntryView, FieldView, PageView, ValueView, Visual } from "../view";

type TableBlock = Extract<BlockPlan, { type: "table" }>;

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
 * The dot of a state.
 * @param tone its colour
 * @returns the dot
 */
function dotElement(tone: string): HTMLElement {
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.dataset["tone"] = tone;
  return dot;
}

/**
 * Write a value with its dot.
 * @param target the element for it
 * @param view the value
 */
function writeValue(target: Element, view: ValueView): void {
  const parts: HTMLElement[] = [];
  if (view.dot !== null) parts.push(dotElement(view.dot));
  if (view.text !== "") {
    const text = document.createElement("span");
    text.className = "value-text";
    text.textContent = view.text;
    parts.push(text);
  }
  target.replaceChildren(...parts);
}

/** What is divided into cells when the page is complete: how many fit is only known then. */
let unfilled: { readonly element: HTMLElement; readonly fill: (width: number) => void }[] = [];

/** Divide the new strips and bars into as many cells as they are wide. */
function fillCells(): void {
  for (const { element, fill } of unfilled) fill(Number.parseFloat(getComputedStyle(element).width));
  unfilled = [];
}

/**
 * A strip with the history of a value.
 * @param strip the empty strip
 * @param track the history
 */
function fillStrip(strip: HTMLElement, track: HistoryTrack): void {
  const fill = (width: number): void => {
    const { count, gap } = stripCells(width, strip.currentCSSZoom);
    strip.style.setProperty("--slot-gap", `${gap}px`);
    strip.replaceChildren(
      ...historyCells(track, count).map(({ mark, fill: height }) => {
        const slot = document.createElement("span");
        slot.className = "slot";
        slot.dataset["mark"] = mark;
        slot.style.setProperty("--fill", `${height}%`);
        return slot;
      }),
    );
  };
  unfilled.push({ element: strip, fill });
}

/**
 * A bar.
 * @param visual its length and whether it is made of blocks
 * @param level the color
 * @returns the bar
 */
function barElement(visual: Extract<Visual, { form: "bar" }>, level: ValueView["level"]): HTMLElement {
  const bar = copyOf(visual.segmented ? "segments" : "bar");
  bar.dataset["level"] = level;
  if (visual.segmented) {
    const fill = (width: number): void => {
      const lit = litSegments(visual.fill, segmentsIn(width));
      bar.replaceChildren(
        ...lit.map((isLit) => {
          const segment = document.createElement("span");
          segment.toggleAttribute("data-lit", isLit);
          return segment;
        }),
      );
    };
    unfilled.push({ element: bar, fill });
  } else bar.style.setProperty("--fill", `${visual.fill}%`);
  return bar;
}

/**
 * Write the names of an axis.
 * @param axis the element for them
 * @param labels the names, the top first
 */
function writeAxis(axis: Element, labels: readonly string[]): void {
  [...axis.children].forEach((label, index) => {
    label.textContent = labels[index] ?? "";
  });
}

/**
 * A graph.
 * @param graph its line and the names of its axis
 * @returns the graph
 */
function plotElement(graph: Extract<Visual, { form: "plot" }>): HTMLElement {
  const plot = copyOf("plot");
  part(plot, ".plot-lines").setAttribute("viewBox", PLOT_VIEWBOX);
  part(plot, ".plot-grid").setAttribute("d", PLOT_GRID);
  part(plot, ".plot-midline").setAttribute("d", PLOT_MIDLINE);
  part(plot, ".plot-line").setAttribute("d", graph.line);
  part(plot, ".plot-fill").setAttribute("d", graph.area);
  writeAxis(part(plot, ".axis"), graph.axis);
  return plot;
}

/** The largest text in a ring and the width for it, in the units of its view box, and the width of a character. */
const RING_TEXT_SIZE = 28;
const RING_TEXT_WIDTH = 68;
const RING_CHARACTER = 0.62;

/**
 * Rings side by side.
 * @param fields the values of the card
 * @param block which of them are rings
 * @returns the rings
 */
function ringsElement(
  fields: readonly FieldView[],
  block: Extract<BlockPlan, { type: "rings" }>,
): HTMLElement {
  const rings = copyOf("rings");
  for (const field of block.fields) {
    const view = fields[field];
    if (view?.visual?.form !== "ring") continue;
    const { fill, lines } = view.visual;
    const [number = "", unit = ""] = lines;
    const ring = copyOf("ring");
    ring.dataset["level"] = view.level;
    ring.toggleAttribute("data-unit", unit !== "");
    ring.style.setProperty("--arc", String(fill));
    const size = Math.min(RING_TEXT_SIZE, RING_TEXT_WIDTH / (number.length * RING_CHARACTER));
    ring.style.setProperty("--size", `${size}px`);
    part(ring, ".ring-value").textContent = number;
    part(ring, ".ring-unit").textContent = unit;
    part(ring, ".label").textContent = view.label;
    rings.append(ring);
  }
  return rings;
}

/**
 * What is drawn for a value beside its text.
 * @param view the value
 * @returns nothing for a text alone, and for a ring, which holds its text
 */
function visualElements(view: ValueView): HTMLElement[] {
  const { visual, level } = view;
  switch (visual?.form) {
    case undefined:
    case "ring":
      return [];
    case "bar":
      return [barElement(visual, level)];
    case "plot":
      return [plotElement(visual)];
    case "history": {
      const history = copyOf("history");
      writeAxis(part(history, ".axis"), visual.axis);
      const strip = document.createElement("div");
      strip.className = "strip";
      history.append(strip);
      fillStrip(strip, visual.track);
      return [history];
    }
    case "states": {
      const states = copyOf("states");
      fillStrip(states, visual.track);
      return [states];
    }
  }
}

/**
 * What a list says instead of its entries.
 * @param note the text
 * @returns the element
 */
function noteElement(note: string): HTMLElement {
  const element = document.createElement("p");
  element.className = "note";
  element.textContent = note;
  return element;
}

/**
 * An entry of a table.
 * @param entry the entry
 * @param block where the table stands
 * @param ownBars whether each bar stands in its column; else the only one goes over the whole row
 * @returns the row
 */
function rowElement(entry: EntryView, block: TableBlock, ownBars: boolean): HTMLElement {
  const row = copyOf("row");
  part(row, ".row-name").textContent = entry.name;
  const cells = part(row, ".cells");
  for (const view of entry.cells.slice(0, block.widths.length)) {
    const cell = copyOf("cell");
    cell.dataset["level"] = view.level;
    writeValue(part(cell, ".value"), view);
    cells.append(cell);
    (ownBars ? cell : row).append(...visualElements(view));
  }
  return row;
}

/**
 * A list as a table, which stands side by side on a wide card.
 * @param list the list
 * @param block where it stands
 * @returns the table
 */
function tableElement(list: EntriesView, block: TableBlock): HTMLElement {
  if (list.note !== "") return noteElement(list.note);
  const table = copyOf("table");
  table.style.setProperty("--columns", String(block.columns));
  table.style.setProperty("--row", `${block.rowHeight}px`);
  table.style.setProperty("--side", `${block.width}px`);
  table.style.setProperty(
    "--cells",
    ["minmax(0, 1fr)", ...block.widths.map((width) => `${width}px`)].join(" "),
  );
  const ownBars = hasOwnBars(list);
  for (let start = 0; start < block.shown; start += block.perColumn) {
    const side = copyOf("table-part");
    if (block.head) {
      const head = copyOf("table-head");
      if (block.cut > 0) {
        const unit = block.cut === 1 ? "column" : "columns";
        part(head, ".cut").textContent = block.hasNote ? `+${block.cut} ${unit}` : `+${block.cut}`;
      }
      for (const label of list.labels.slice(0, block.widths.length)) {
        const name = document.createElement("span");
        name.textContent = label;
        head.append(name);
      }
      side.append(head);
    }
    const entries = list.rows.slice(start, Math.min(block.shown, start + block.perColumn));
    side.append(...entries.map((entry) => rowElement(entry, block, ownBars)));
    table.append(side);
  }
  return table;
}

/**
 * A list as boxes.
 * @param list the list
 * @param block where they stand
 * @returns the boxes
 */
function boxesElement(list: EntriesView, block: Extract<BlockPlan, { type: "boxes" }>): HTMLElement {
  if (list.note !== "") return noteElement(list.note);
  const boxes = copyOf("boxes");
  boxes.style.setProperty("--columns", String(block.columns));
  boxes.style.setProperty("--row", `${block.boxHeight}px`);
  for (const entry of list.rows.slice(0, block.shown)) {
    const box = copyOf("box");
    part(box, ".box-name").textContent = entry.name;
    part(box, ".box-cut").textContent = block.cut > 0 ? `+${block.cut}` : "";
    entry.cells.slice(0, block.cells).forEach((view, index) => {
      const line = copyOf("box-line");
      line.dataset["level"] = view.level;
      const label = part(line, ".box-label");
      // A single attribute has the box for itself, like a value in a tile.
      if (block.cells > 1) label.textContent = list.labels[index] ?? "";
      else label.remove();
      writeValue(part(line, ".value"), view);
      box.append(line);
      box.append(...visualElements(view));
    });
    boxes.append(box);
  }
  return boxes;
}

/**
 * A list as columns side by side.
 * @param list the list
 * @param block how many there are and what is written beside them
 * @returns the columns
 */
function chartElement(list: EntriesView, block: Extract<BlockPlan, { type: "chart" }>): HTMLElement {
  const chart = copyOf("chart");
  const axis = part(chart, ".axis");
  if (list.chart === null) return chart;
  const { cell } = list.chart;
  const scale = chartScale(list.chart, block.shown);
  if (block.hasValues) axis.remove();
  else writeAxis(axis, scale.axis);
  const columns = part(chart, ".chart-columns");
  chart.style.setProperty("--columns", String(block.shown));
  list.rows.slice(0, block.shown).forEach(({ name, cells }, index) => {
    const view = cells[cell] as ValueView;
    const column = String(index + 1);
    const slot = document.createElement("span");
    slot.className = "slot";
    slot.dataset["mark"] = view.level;
    slot.style.setProperty("--fill", `${scale.fills[index] ?? 0}%`);
    slot.style.gridColumn = column;
    columns.append(slot);
    if (block.hasValues) {
      const value = document.createElement("span");
      value.className = "chart-value";
      value.dataset["level"] = view.level;
      value.textContent = view.text;
      value.style.gridColumn = column;
      columns.append(value);
    }
    // The last name is left out when its column has less room than the others.
    if (index % block.every === 0 && index + block.every <= Math.max(block.shown, block.every)) {
      const label = document.createElement("span");
      label.className = "chart-name";
      label.textContent = name;
      label.toggleAttribute("data-start", block.every > 1);
      label.style.gridColumn = `${column} / span ${Math.min(block.every, block.shown)}`;
      columns.append(label);
    }
  });
  return chart;
}

/**
 * The name of a list and how many of its entries have no room.
 * @param label the name
 * @param more the entries without room
 * @returns the line
 */
function headingElement(label: string, more: number): HTMLElement {
  const heading = copyOf("heading");
  part(heading, ".label").textContent = label;
  part(heading, ".heading-more").textContent = more > 0 ? `+${more}` : "";
  return heading;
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
    tile.toggleAttribute("data-dot", view.dot !== null && view.text === "");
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
      element.style.setProperty("--line", `${block.height}px`);
      part(element, ".figure-value").replaceChildren(
        ...(view.dot === null ? [] : [dotElement(view.dot)]),
        view.text,
      );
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
  if (block.type === "tiles") return tilesElement(fields, block);
  if (block.type === "rings") return ringsElement(fields, block);
  const view = fields[block.field];
  if (!view) return null;
  switch (block.type) {
    case "heading":
      return headingElement(view.label, block.more);
    case "table":
      return view.entries && tableElement(view.entries, block);
    case "boxes":
      return view.entries && boxesElement(view.entries, block);
    case "chart":
      return view.entries && chartElement(view.entries, block);
    case "bar":
    case "plot":
    case "history":
    case "states":
      return visualElements(view)[0] ?? null;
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
  panel.style.gridColumn = `${plan.column + 1} / span ${plan.columnSpan}`;
  panel.style.gridRow = `${plan.row + 1} / span ${plan.rowSpan}`;
  panel.style.setProperty("--gap", `${plan.gap}px`);
  part(panel, ".panel-title").textContent = card.title;
  part(panel, ".panel-more").textContent = plan.more > 0 ? `+${plan.more}` : "";
  if (card.title === "" && plan.more === 0) part(panel, ".panel-head").remove();

  const columns = part(panel, ".panel-columns");
  for (const sections of plan.columns) {
    const column = document.createElement("div");
    column.className = "panel-column";
    for (const { blocks } of sections) {
      const section = document.createElement("div");
      section.className = "section";
      for (const block of blocks) {
        const element = blockElement(card.fields, block);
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
/** The section the round display shows. */
let currentSection = 0;

/**
 * Divide the section on the round display and write it into the round board.
 * @param view the page
 * @param sectionIndex which section the user picked for the round display
 */
function drawRound(view: PageView, sectionIndex: number): void {
  const card = view.cards[Math.min(sectionIndex, view.cards.length - 1)];
  if (!card) return;
  const { plan, width, height, zoom, left, top } = planRound(card);
  const board = el("round-board");
  board.style.setProperty("--s", String(zoom));
  board.style.left = `${left}px`;
  board.style.top = `${top}px`;
  const panel = panelElement(card, { ...plan, column: 0, row: 0, columnSpan: 1, rowSpan: 1 });
  const grid = document.createElement("div");
  grid.className = "grid";
  grid.style.width = `${width}px`;
  grid.style.setProperty("--columns", "1");
  grid.style.setProperty("--rows", `${height}px`);
  grid.append(panel);
  board.replaceChildren(grid);
  el("round-stale").hidden = !view.stale;
  // The strips are measured only when their board is in the document and visible.
  fillCells();
}

/**
 * Write the values and divide the display.
 * @param view the page
 * @param sectionIndex which section the user picked for the round display
 */
function draw(view: PageView, sectionIndex: number): void {
  setRoundMessage(false);
  if (document.documentElement.hasAttribute("data-round")) {
    drawRound(view, sectionIndex);
    return;
  }
  el("round-stale").hidden = true;
  el("message").hidden = true;
  el("data").hidden = false;
  el("data").toggleAttribute("data-stale", view.stale);
  el("title").textContent = view.title;
  el("badge-text").textContent = view.badge;
  const board = el("board");
  const { room, landscape } = boardOf(window.innerWidth, window.innerHeight);
  const plan = planBoard(view.cards, room, landscape, view.columns);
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
  fillCells();
}

/**
 * Show a waiting/status/error card.
 * @param card the message card
 */
function showMessage(card: MessageCard): void {
  current = null;
  setRoundMessage(true);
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
// Before the card is mounted: a resize (round to square and back) draws the page anew first and is captured then.
window.addEventListener("resize", () => {
  if (current !== null) draw(current, currentSection);
});
mountTickingCard<
  LiveCard | MessageOnly,
  MessageOnly,
  { style: CardStyle; roundSection: number; page: PageView }
>({
  tickMs: TICK_MS,
  notify: createRenderNotifier(400),
  isMessage: (card): card is MessageOnly => card.body.kind === "message",
  showMessage: (card) => {
    applyStyle(card.style);
    showMessage(card.body);
  },
  buildView: (card, now) => ({
    style: card.style,
    roundSection: card.roundSection,
    page: pageView((card as LiveCard).body, now),
  }),
  showView: ({ style, roundSection, page }) => {
    applyStyle(style);
    // New colours only (the colour cycle sends them every second): nothing has to be placed again.
    if (JSON.stringify(page) === JSON.stringify(current) && roundSection === currentSection) return;
    currentSection = roundSection;
    current = page;
    draw(page, roundSection);
  },
});
