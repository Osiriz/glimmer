// The displays Glimmer knows, drawn to scale (README, "Supported displays").

/** Inches, picture width and height in pixels (upright), and whether it is round. */
const DISPLAYS = [
  [2.1, 480, 480, true],
  [2.8, 480, 480, true],
  [2.88, 480, 480],
  [3.4, 480, 480],
  [3.5, 320, 480],
  [3.92, 1080, 1240],
  [4, 720, 720],
  [4.5, 768, 1024],
  [4.6, 320, 960],
  [5, 480, 800],
  [5.2, 720, 1280],
  [6.2, 480, 1280],
  [6.5, 720, 1568],
  [6.8, 1080, 2320],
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
/** Drawing units per inch, and between two displays. */
const INCH = 16;
const GAP = 13;

/**
 * The row of displays.
 * @returns {string} the figure as HTML
 */
export function lineup() {
  const tallest = Math.max(...DISPLAYS.map(([inches, w, h]) => (inches * INCH * h) / Math.hypot(w, h)));
  const floor = Math.ceil(tallest) + 4;
  let x = 2;
  const shapes = DISPLAYS.map(([inches, w, h, round]) => {
    const scale = (inches * INCH) / Math.hypot(w, h);
    // The diagonal of a round display is its diameter.
    const width = round ? inches * INCH : w * scale;
    const height = round ? inches * INCH : h * scale;
    const slot = Math.max(width, 25);
    const left = x + (slot - width) / 2;
    const middle = (x + slot / 2).toFixed(1);
    x += slot + GAP;
    const tested = inches === TESTED ? ' class="tested"' : "";
    return `<g${tested}><rect x="${left.toFixed(1)}" y="${(floor - height).toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" rx="${round ? (width / 2).toFixed(1) : 3}"/><text x="${middle}" y="${floor + 19}">${inches}"</text></g>`;
  });
  const total = Math.ceil(x - GAP + 2);
  return `<figure class="lineup">
          <div class="lineup-scroll" tabindex="0" role="region" aria-label="Sizes of the displays">
            <svg viewBox="0 0 ${total} ${floor + 26}" width="${total}" height="${floor + 26}" role="img" aria-label="${DISPLAYS.length} display sizes from 2.1 to 14.5 inches, drawn to scale. Only the 3.5 inch one is filled: it is the tested one.">${shapes.join("")}</svg>
          </div>
          <figcaption><span class="key tested">tested on the real display</span><span class="key">experimental</span><span>All to scale, diagonals in inches</span></figcaption>
        </figure>`;
}
