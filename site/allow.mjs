// The guide "How to allow the file" as a drawing: the Explorer, its menu and the properties of the file. Drawn after
// Windows 11, with the English words of Windows. What is shown when is in src/allow.ts and styles.css.

/** Line icons on a field of 16 x 16. */
const ICONS = {
  cut: "M4 2l7 9M12 2L5 11M4.500 11a2 2 0 1 0 .01 0M11.500 11a2 2 0 1 0 .01 0",
  copy: "M6 2h7v9H6zM10 11v3H3V5h3",
  rename: "M9 4H2v8h7M12 4h2v8h-2M10.500 2v12M4.500 10L6 6l1.500 4",
  share: "M7 3H3v10h10V9M9 6c1-2 2-2 5-2M11.500 1.500L14 4l-2.500 2.500",
  remove: "M3 4h10M6 4V2h4v2M4.500 4l.7 10h5.600l.7-10M7 7v4M9 7v4",
  open: "M3 2h10v12H3zM8 5.500v5M5.500 8h5",
  admin: "M2 3h12v6M2 3v9h5M11 8l3 1v2c0 2-1.500 3-3 3.500C9.500 14 8 13 8 11V9z",
  pin: "M9 2l5 5-3 1-3 4-4-4 4-3zM6 10l-4 4",
  star: "M8 2l1.800 3.900 4.200.5-3.100 2.900.8 4.200L8 11.400l-3.700 2.100.8-4.200L2 6.400l4.200-.5z",
  zip: "M2 3h5l1 2h6v8H2zM10 5v8M9 7h2M9 9h2M9 11h2",
  path: "M2 3h12v10H2zM4 6v4M6.500 6l2 4M10 10h2",
  wrench: "M13.500 4.500l-2 2-2-2 2-2a4 4 0 0 0-5 5L2 12l2 2 4.500-4.500a4 4 0 0 0 5-5z",
  more: "M7 3H3v10h10V9M9 2.500h4.500V7M13 3L7.500 8.500",
};

/** The rows of the menu: icon, text and what stands on the right. */
const ROWS = [
  ["open", "Open", "Enter"],
  ["share", "Share with", "›"],
  ["admin", "Run as administrator", ""],
  ["pin", "Pin to Start", ""],
  ["star", "Add to Favorites", ""],
  ["zip", "Compress to...", "›"],
  ["path", "Copy as path", "Ctrl+Shift+C"],
  ["wrench", "Properties", "Alt+Enter"],
  ["more", "Show more options", ""],
];
const ROW = 32;
/** The name as the README writes it: a real number would be old with the next release. */
const FILE = "Glimmer-Setup-X.Y.Z.exe";

const icon = (name, x, y) => `<path class="icon" transform="translate(${x} ${y})" d="${ICONS[name]}"/>`;
const text = (x, y, words, more = "") => `<text x="${x}" y="${y}"${more}>${words}</text>`;

/**
 * The icon of the app as Windows shows it: the file itself, so it keeps its colours when the page changes its own.
 * @param {number} x left
 * @param {number} y top
 * @param {number} size width and height
 * @returns {string} the drawing
 */
const logo = (x, y, size) => `<image href="favicon.svg" x="${x}" y="${y}" width="${size}" height="${size}"/>`;

/** @returns {string} the window behind everything, with the file */
function explorer() {
  return `<rect class="desk-top" x=".5" y=".5" width="479" height="559" rx="12"/>
    <path class="bar-top" d="M1 44V12A11 11 0 0 1 12 1H468A11 11 0 0 1 479 12V44Z"/>
    ${text(22, 28, "This PC")}${text(82, 28, "›")}${text(100, 28, "Downloads")}
    ${text(22, 71, "Sort")}${text(78, 71, "View")}${text(136, 71, "•••")}
    <path class="rule" d="M1 90H479"/>
    ${text(24, 120, "Today")}
    <g class="file"><rect class="tile" x="26" y="134" width="118" height="112" rx="5"/>${logo(59, 142, 52)}
    ${text(85, 214, "Glimmer-Setup-", ' text-anchor="middle"')}${text(85, 232, "X.Y.Z.exe", ' text-anchor="middle"')}</g>`;
}

/** @returns {string} the menu of the right mouse button */
function menu() {
  const quick = ["cut", "copy", "rename", "share", "remove"].map((name, i) => icon(name, 24 + i * 56, 14));
  const rows = ROWS.map(([name, words, right], i) => {
    const y = 52 + i * ROW + (i === ROWS.length - 1 ? 8 : 0);
    const chosen = words === "Properties" ? ' class="chosen"' : "";
    return `<g${chosen}><rect class="row" x="5" y="${y}" width="280" height="${ROW - 2}" rx="5"/>${icon(name, 16, y + 7)}${text(44, y + 20, words)}${text(274, y + 20, right, ' class="dim" text-anchor="end"')}</g>`;
  });
  const last = 52 + (ROWS.length - 1) * ROW + 3;
  return `<g transform="translate(98 186)"><g class="menu"><rect class="sheet" width="290" height="354" rx="9"/>${quick.join("")}
    <path class="rule" d="M1 46H289M1 ${last}H289"/>${rows.join("")}</g></g>`;
}

/** @returns {string} the properties of the file */
function properties() {
  const tabs = [
    ["Security", 12, 40],
    ["Details", 136, 40],
    ["Previous Versions", 260, 40],
    ["Compatibility", 136, 66],
    ["Digital Signatures", 260, 66],
  ].map(
    ([name, x, y]) =>
      `<rect class="tab" x="${x}" y="${y}" width="124" height="26"/>${text(x + 62, y + 18, name, ' text-anchor="middle"')}`,
  );
  return `<g transform="translate(42 44)"><g class="properties"><rect class="dialog" width="396" height="480" rx="9"/>
    ${logo(10, 9, 18)}${text(34, 23, `${FILE} Properties`)}<path class="cross" d="M368 13l10 10M378 13l-10 10"/>
    ${tabs.join("")}<rect class="page" x="12" y="92" width="372" height="336"/>
    <path class="page" d="M10 93V63H138V93"/><path class="cover" d="M11 92H137V95H11Z"/>${text(74, 82, "General", ' text-anchor="middle"')}
    ${logo(24, 106, 40)}<rect class="box" x="100" y="112" width="270" height="26"/>${text(108, 130, FILE)}
    <path class="groove" d="M26 156H370M26 236H370M26 302H370"/>
    ${text(26, 180, "Type of file:")}${text(116, 180, "Application (.exe)")}
    ${text(26, 202, "Description:")}${text(116, 202, "Turns a small USB display into a...")}
    ${text(26, 224, "Location:")}${text(116, 224, "C:\\Users\\You\\Downloads")}
    ${text(26, 262, "Attributes:")}<rect class="box" x="116" y="250" width="14" height="14" rx="3"/>${text(137, 262, "Read-only")}
    <rect class="box" x="116" y="274" width="14" height="14" rx="3"/>${text(137, 286, "Hidden")}
    <rect class="press" x="276" y="246" width="94" height="26" rx="4"/>${text(323, 264, "Advanced...", ' text-anchor="middle"')}
    ${text(26, 330, "Security:")}${["This file came from", "another computer and", "might be blocked to help", "protect this computer."].map((line, i) => text(116, 330 + i * 18, line)).join("")}
    <rect class="spot" x="274" y="336" width="98" height="36" rx="8"/>
    <rect class="box tickbox" x="284" y="346" width="16" height="16" rx="3"/><path class="tick" pathLength="1" d="M287.500 354l3.500 3.500 6-7"/>${text(308, 359, "Unblock")}
    <rect class="press ok" x="112" y="440" width="84" height="28" rx="4"/>${text(154, 459, "OK", ' text-anchor="middle"')}
    <rect class="press" x="206" y="440" width="84" height="28" rx="4"/>${text(248, 459, "Cancel", ' text-anchor="middle"')}
    <rect class="press" x="300" y="440" width="84" height="28" rx="4"/>${text(342, 459, "Apply", ' text-anchor="middle"')}</g></g>`;
}

/**
 * The guide. Without the script and with "reduce motion" it stands at the picture that matters: the tick.
 * @returns {string} the figure as HTML
 */
export function allowGuide() {
  return `<figure class="guide" id="guide" data-scene="ticked">
          <svg viewBox="0 0 480 560" role="img" aria-label="Drawing: a right-click on the downloaded file opens a menu. Properties opens a window, and at the bottom of its General tab is the box Unblock.">
    ${explorer()}
    ${menu()}
    ${properties()}
    <g class="pointer"><circle class="ripple" r="17"/><path d="M0 0V19L4.700 14.800L7.700 21.500L10.800 20.100L7.900 13.600H14Z"/></g>
          </svg>
        </figure>`;
}
