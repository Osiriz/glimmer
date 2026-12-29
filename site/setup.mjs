// The guide "From the terminal to your PIN" as a drawing: a terminal, a browser and the display. The words are those of
// Docker Compose, of the login page and of the code on the display, shortened. What is shown when is in src/guide.ts and
// styles.css.

/** Invented, as the host name is. The same digits stand on the display and in the browser. */
const CODE = "482913";
const ADDRESS = "http://homeserver:8080/";
/** What Docker Compose says at the first start: what, its name, and what happened to it. */
const OUTPUT = [
  ["Image", "ghcr.io/osiriz/glimmer", "Pulled"],
  ["Network", "glimmer_default", "Created"],
  ["Container", "glimmer-glimmer-1", "Started"],
];
/** The width of one character in the terminal and in the address bar. */
const CHAR = 9;
const ADDRESS_CHAR = 8;

const text = (x, y, words, more = "") => `<text x="${x}" y="${y}"${more}>${words}</text>`;
const middle = (x, y, words, name) => text(x, y, words, ` class="${name}" text-anchor="middle"`);
/** Text with a fixed width, so that the cursor meets its end in every font. */
const typed = (x, y, words, char) =>
  text(x, y, words, ` class="typed" textLength="${words.length * char}" lengthAdjust="spacingAndGlyphs"`);
const logo = (x, y, size) => `<image href="favicon.svg" x="${x}" y="${y}" width="${size}" height="${size}"/>`;

/** @returns {string} the terminal: the command is typed, and the answer comes line by line */
function terminal() {
  const command = "docker compose up -d";
  const lines = OUTPUT.map(([what, name, done], i) => {
    const y = 118 + i * 30;
    return `<g class="line">${text(24, y, "✔", ' class="good"')}${text(46, y, what)}${text(142, y, name)}${text(456, y, done, ' class="good" text-anchor="end"')}</g>`;
  });
  return `<g class="terminal"><rect class="pane" x=".5" y=".5" width="479" height="307" rx="12"/>
    <path class="pane-rule" d="M1 36H479"/><path class="prompt-icon" d="M18 13l6 5-6 5M28 23h8"/>${text(48, 23, "Terminal", ' class="quiet"')}
    ${text(24, 74, "$", ' class="good"')}${typed(46, 74, command, CHAR)}
    <rect class="hide command-hide" x="46" y="56" width="${command.length * CHAR + 2}" height="26"/><rect class="caret command-caret" x="46" y="59" width="9" height="19"/>
    ${lines.join("")}
    <g class="line">${text(24, 218, "$", ' class="good"')}<rect class="caret" x="46" y="203" width="9" height="19"/></g></g>`;
}

/**
 * A row of cells as on the login page.
 * @param {number} x left
 * @param {number} y top
 * @param {number} width width of a cell
 * @param {number} height height of a cell
 * @param {string} name the class of the row
 * @param {string} digits what is in the cells, nothing for the dots of a PIN
 * @returns {string} the drawing
 */
function cells(x, y, width, height, name, digits = "") {
  const all = Array.from({ length: 6 }, (_, i) => {
    const left = x + i * (width + 8);
    const center = left + width / 2;
    const content = digits
      ? middle(center, y + height / 2 + 8, digits[i], "digit")
      : `<circle class="digit" cx="${center}" cy="${y + height / 2}" r="5"/>`;
    return `<g><rect class="cell" x="${left}" y="${y}" width="${width}" height="${height}" rx="8"/>${content}</g>`;
  });
  return `<g class="cells ${name}">${all.join("")}</g>`;
}

/**
 * The clock, which Glimmer shows until something else is chosen, on a field of 140 x 210.
 * @returns {string} the drawing
 */
function clock() {
  return `<circle class="good" cx="13" cy="17" r="2.500"/>${text(20, 20.5, "TUE · 29 DEC", ' class="clock-date"')}<path class="pane-rule" d="M10 30H130"/>
    ${middle(70, 98, "10:24", "clock-time")}${middle(70, 116, "LOCAL TIME", "clock-date")}
    <rect class="track" x="14" y="128" width="112" height="3" rx="1.500"/><rect class="good" x="14" y="128" width="62" height="3" rx="1.500"/>
    <rect class="clock-box" x="10" y="164" width="57" height="32" rx="5"/><rect class="track" x="16" y="183" width="45" height="3" rx="1.500"/><rect class="second" x="16" y="183" width="19" height="3" rx="1.500"/>${text(16, 177, "DAY", ' class="clock-date"')}
    <rect class="clock-box" x="73" y="164" width="57" height="32" rx="5"/><rect class="track" x="79" y="183" width="45" height="3" rx="1.500"/><rect class="good" x="79" y="183" width="44" height="3" rx="1.500"/>${text(79, 177, "YEAR", ' class="clock-date"')}`;
}

/** @returns {string} the browser with the three pages, one after the other */
function browser() {
  return `<g class="browser"><rect class="pane" x=".5" y=".5" width="479" height="307" rx="12"/>
    <path class="nav-icon" d="M24 17l-6 6 6 6M44 17l6 6-6 6M79 19a7 7 0 1 0 1 7M80 16v5h-5"/>
    <rect class="address" x="98" y="9" width="364" height="28" rx="14"/>${typed(114, 28, ADDRESS, ADDRESS_CHAR)}
    <rect class="hide address-hide" x="113" y="12" width="${ADDRESS.length * ADDRESS_CHAR + 2}" height="22"/><rect class="caret address-caret" x="113" y="15" width="2" height="16"/>
    <path class="pane-rule" d="M1 46H479"/>
    <g class="view welcome-view">${logo(220, 58, 40)}${middle(240, 124, "Welcome", "view-title")}
      ${middle(240, 148, "Enter the code your display is showing right now.", "quiet")}
      ${cells(88, 168, 44, 54, "code-cells", CODE)}${middle(240, 252, "Valid for 9:58", "quiet")}</g>
    <g class="view pin-view">${middle(240, 78, "Your PIN", "view-title")}
      ${middle(240, 104, "New PIN", "label")}${cells(112, 114, 36, 40, "first-cells")}
      ${middle(240, 178, "Repeat the new PIN", "label")}${cells(112, 188, 36, 40, "second-cells")}
      <rect class="save" x="112" y="248" width="256" height="38" rx="10"/>${middle(240, 272, "Save PIN", "save-text")}</g>
    <g class="view ready-view">${logo(18, 56, 24)}${text(50, 74, "Glimmer", ' class="view-title"')}
      <rect class="card-box" x="18" y="92" width="270" height="198" rx="12"/>${text(36, 122, "Content source", ' class="label"')}
      ${text(36, 150, "Content", ' class="quiet"')}<rect class="cell" x="36" y="160" width="234" height="36" rx="8"/>${text(50, 183, "Clock")}<path class="nav-icon" d="M246 175l5 5 5-5"/>
      <rect class="load" x="36" y="234" width="234" height="36" rx="10"/>${middle(153, 257, "Load", "label")}
      <rect class="card-box" x="302" y="58" width="160" height="232" rx="12"/><g transform="translate(312 69)"><rect class="screen" width="140" height="210" rx="4"/>${clock()}</g></g></g>`;
}

/** @returns {string} the display: dark, the clock, or the code */
function display() {
  return `<g class="display"><rect class="glow" x="-5" y="-5" width="170" height="240" rx="18"/><rect class="case" width="160" height="230" rx="13"/><g transform="translate(10 10)"><rect class="screen" width="140" height="210" rx="4"/>
    <g class="on-clock">${clock()}</g>
    <g class="on-code">${logo(53, 24, 34)}${middle(70, 78, "Set up your PIN", "code-title")}
      <rect class="code-box" x="9" y="92" width="122" height="40" rx="7"/>${middle(70, 120, `${CODE.slice(0, 3)} ${CODE.slice(3)}`, "code-digits")}
      ${middle(70, 156, "Enter this code on", "code-text")}${middle(70, 169, "the Glimmer page.", "code-text")}</g></g></g>`;
}

/**
 * The guide. Without the script and with "reduce motion" it stands at the picture that matters: the code in both places.
 * @returns {string} the figure as HTML
 */
export function setupGuide() {
  return `<figure class="guide setup" id="setup-guide" data-scene="enter">
          <svg viewBox="0 0 480 560" role="img" aria-label="Drawing: docker compose up -d in a terminal starts Glimmer, and the display shows a clock. The page opened in a browser asks for a code, which the display shows. Then the page asks for a new PIN, twice, and opens the settings.">
    ${terminal()}
    ${browser()}
    ${display()}
    <g class="pointer"><circle class="ripple" r="17"/><path d="M0 0V19L4.700 14.800L7.700 21.500L10.800 20.100L7.900 13.600H14Z"/></g>
          </svg>
        </figure>`;
}
