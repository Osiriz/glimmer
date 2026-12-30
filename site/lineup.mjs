// The displays Glimmer knows, drawn to scale (README, "Supported displays").

/** Inches, picture width and height in pixels (upright), and whether it is round. */
const DISPLAYS = [
  [2.1, 480, 480, true],
  [2.8, 480, 480, true],
  [2.88, 480, 480, true],
  [3.4, 480, 480, true],
  [3.5, 320, 480],
  [3.92, 1080, 1240],
  [4, 720, 720],
  [4.3, 480, 800],
  [4.5, 768, 1024],
  [4.6, 320, 960],
  [5, 480, 800],
  [5.2, 720, 1280],
  [6, 540, 1110],
  [6.2, 480, 1280],
  [6.5, 720, 1568],
  [6.8, 1080, 2320],
  [6.86, 480, 1280],
  [7, 600, 1024],
  [8, 800, 1280],
  [8.8, 480, 1920],
  [9.2, 464, 1920],
  [10, 1200, 1920],
  [11.3, 440, 1920],
  [12.3, 720, 1920],
  [12.4, 666, 2560],
  [14.5, 720, 2560],
];
const TESTED = 3.5;
/** Drawing units per inch. */
const INCH = 16;
/** One row for a wide window. */
const WIDE = { name: "wide", rows: [DISPLAYS], slot: 25, gap: 13, label: 19, below: 26, unit: '"' };
/** Two rows for a phone, with labels that are still readable at half the size. The caption names the unit. */
const NARROW = {
  name: "narrow",
  rows: [DISPLAYS.slice(0, 14), DISPLAYS.slice(14)],
  slot: 48,
  gap: 6,
  label: 24,
  below: 32,
  unit: "",
};

/**
 * The size of a display in the drawing.
 * @param {(number | boolean)[]} display an entry of DISPLAYS
 * @returns {{ width: number, height: number }} the size in drawing units
 */
function sizeOf([inches, w, h, round]) {
  // The diagonal of a round display is its diameter.
  if (round) return { width: inches * INCH, height: inches * INCH };
  const scale = (inches * INCH) / Math.hypot(w, h);
  return { width: w * scale, height: h * scale };
}

/**
 * One drawing of all displays.
 * @param {typeof WIDE} layout the rows and their measures
 * @returns {string} the drawing as SVG
 */
function drawing({ name, rows, slot, gap, label, below, unit }) {
  const slotOf = (display) => Math.max(sizeOf(display).width, slot);
  const slots = rows.map((row) => row.reduce((sum, display) => sum + slotOf(display), 0));
  const inner = Math.max(...rows.map((row, i) => slots[i] + gap * (row.length - 1)));
  let floor = 0;
  const shapes = rows.flatMap((row, i) => {
    floor += Math.ceil(Math.max(...row.map((display) => sizeOf(display).height))) + 4 + (i > 0 ? below : 0);
    // Every row is as wide as the widest one.
    const space = (inner - slots[i]) / (row.length - 1);
    let x = 2;
    return row.map((display) => {
      const [inches, , , round] = display;
      const { width, height } = sizeOf(display);
      const middle = x + slotOf(display) / 2;
      x += slotOf(display) + space;
      const kind = inches === TESTED ? ' class="tested"' : round ? ' class="round"' : "";
      return `<g${kind} data-inches="${inches}"><rect x="${(middle - width / 2).toFixed(1)}" y="${(floor - height).toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" rx="${round ? (width / 2).toFixed(1) : 3}"/><text x="${middle.toFixed(1)}" y="${floor + label}">${inches}${unit}</text></g>`;
    });
  });
  const total = Math.ceil(inner + 4);
  return `<svg class="${name}" viewBox="0 0 ${total} ${floor + below}" width="${total}" height="${floor + below}" role="img" aria-label="${DISPLAYS.length} display sizes from 2.1 to 14.5 inches, drawn to scale. Only the 3.5 inch one is filled: it is the tested one. The round ones are grey: the cards are not optimized for them.">${shapes.join("")}</svg>`;
}

/**
 * The displays side by side. The style sheet shows the drawing that fits the window.
 * @returns {string} the figure as HTML
 */
export function lineup() {
  return `<figure class="lineup">
          ${drawing(WIDE)}
          ${drawing(NARROW)}
          <figcaption><span class="key tested">tested on the real display</span><span class="key">built in, experimental</span><span class="key round">round: current cards not optimized, corners cut off</span><span>All to scale, diagonals in inches</span></figcaption>
        </figure>`;
}
