/**
 * Renders the Unraid status card into the static template page.
 *
 * The page receives a validated card from the main process and writes every
 * value with textContent / style properties — never as HTML. The uptime is
 * counted from the boot time on a slow timer while the status card is shown;
 * the main process captures the page only when its text actually changed.
 */

import { buildStatusView, buildUnraidRoundView, diskColumns } from "../view";
import type { BarView, PoolView, StatusView, TileView, UnraidRoundView } from "../view";
import { drawStrokes } from "../../../sourcekit/card/roundDraw";
import type { UnraidCard } from "../model";
import { isLowUprightPage } from "../../../shared/display/displayScale";
import {
  createRenderNotifier,
  el,
  fitToDisplay,
  mountTickingCard,
  setRoundMessage,
} from "../../../sourcekit/card/runtime";

/** How often the uptime is re-evaluated (its text changes once a minute at most). */
const TICK_MS = 30_000;

/**
 * Write a usage bar.
 * @param id the id of the bar's fill element
 * @param bar the fill width and colour level
 */
function showBar(id: string, bar: BarView): void {
  const fill = el(id);
  fill.style.width = `${Math.round(bar.percent * 10) / 10}%`;
  fill.dataset["level"] = bar.level;
}

/**
 * A copy of the element of a template.
 * @param id the template's id
 * @returns the element
 * @throws Error when the template is empty
 */
function fromTemplate(id: string): HTMLElement {
  const copy = el<HTMLTemplateElement>(id).content.firstElementChild?.cloneNode(true);
  if (!(copy instanceof HTMLElement)) throw new Error(`Template #${id} is empty.`);
  return copy;
}

/**
 * A part of a copied template.
 * @param root the copy
 * @param selector the CSS selector of the part
 * @returns the element
 * @throws Error when the template lacks the part
 */
function part(root: HTMLElement, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`Template element ${selector} is missing.`);
  return found;
}

/**
 * Write the further pools and the disk temperatures.
 * @param pools the further cache pools
 * @param temps the temperature text of every data disk
 */
function showMore(pools: readonly PoolView[], temps: readonly string[]): void {
  el("storage-more").hidden = pools.length === 0 && temps.length === 0;
  el("more-pools").replaceChildren(
    ...pools.map((view) => {
      const block = fromTemplate("more-pool");
      part(block, ".pool-label").textContent = view.labelText;
      part(block, ".pool-size").textContent = view.sizeText;
      const fill = part(block, ".bar-fill");
      fill.style.width = `${Math.round(view.percent * 10) / 10}%`;
      fill.dataset["level"] = view.level;
      return block;
    }),
  );
  el("disks").replaceChildren(
    ...temps.map((temp) => {
      const disk = fromTemplate("disk");
      part(disk, ".disk-temp").textContent = temp;
      return disk;
    }),
  );
}

/** Arrange the disks and hide the further pools and disks that end below their box (all are shown first). */
function fitMore(): void {
  const box = el("storage-more");
  const disks = el("disks");
  const items = [...el("more-pools").children, ...disks.children].filter(
    (item): item is HTMLElement => item instanceof HTMLElement,
  );
  for (const item of items) item.hidden = false;
  if (disks.childElementCount > 0) {
    const style = getComputedStyle(disks);
    const gap = Number.parseFloat(style.columnGap) || 0;
    const least = Number.parseFloat(style.getPropertyValue("--disk-min")) || 1;
    const most = Math.max(1, Math.floor((disks.clientWidth + gap) / (least + gap)));
    disks.style.setProperty("--columns", String(diskColumns(disks.childElementCount, most)));
  }
  const limit = box.clientHeight;
  const hide = items.filter((item) => item.offsetTop + item.offsetHeight > limit);
  for (const item of hide) item.hidden = true;
}

/**
 * Write one capacity block of the storage card.
 * @param prefix the element id prefix ("array" or "cache")
 * @param view the block's texts and bar values
 */
function showPool(prefix: string, view: PoolView): void {
  el(`${prefix}-label`).textContent = view.labelText;
  el(`${prefix}-size`).textContent = view.sizeText;
  showBar(`${prefix}-bar`, view);
}

/**
 * Write one of the small tiles.
 * @param prefix the element id prefix ("docker", "vms" or "uptime")
 * @param view the tile's texts
 */
function showTile(prefix: string, view: TileView): void {
  el(`${prefix}-value`).textContent = view.valueText;
  el(`${prefix}-sub`).textContent = view.subText;
}

/**
 * Write the whole status card.
 * @param view the view model
 */
function showStatus(view: StatusView): void {
  setRoundMessage(false);
  showRound(buildUnraidRoundView(view));
  el("message").hidden = true;
  el("status").hidden = false;

  el("hostname").textContent = view.hostname;
  el("version").textContent = view.versionText;
  el("stale").hidden = !view.stale;
  el("badge").dataset["state"] = view.badge.state;
  el("badge-text").textContent = view.badge.text;

  el("cpu-pct").textContent = view.cpu.percentText;
  el("cpu-temp").textContent = view.cpu.tempText;
  el("cpu-threads").textContent = view.cpu.threadsText;
  showBar("cpu-bar", view.cpu);

  el("ram-pct").textContent = view.ram.percentText;
  el("ram-total").textContent = view.ram.totalText;
  el("ram-used").textContent = view.ram.usedText;
  showBar("ram-bar", view.ram);

  el("parity").textContent = view.storage.parityText;
  el("parity").dataset["state"] = view.badge.state;
  showPool("array", view.storage.array);
  el("cache").hidden = view.storage.cache === null;
  if (view.storage.cache) showPool("cache", view.storage.cache);
  showMore(view.storage.morePools, view.storage.diskTemps);
  el("avg-temp").textContent = view.storage.avgTempText;
  el("array-state").textContent = view.storage.arrayStateText;

  showTile("docker", view.docker);
  showTile("vms", view.vms);
  showTile("uptime", view.uptime);
}

/**
 * Show the round view.
 * @param view the round status data
 */
function showRound(view: UnraidRoundView): void {
  drawStrokes(el("round-rings"), view.strokes);
  for (let index = 0; index < 3; index += 1) {
    const row = el(`round-row-${index}`);
    const value = view.rows[index];
    row.hidden = value === undefined;
    if (!value) continue;
    row.style.top = `${value.top}px`;
    row.style.setProperty("--ring", value.color);
    const name = row.querySelector<HTMLElement>(".round-name");
    const figure = row.querySelector<HTMLElement>(".round-figure");
    const number = figure?.firstElementChild;
    const note = row.querySelector<HTMLElement>(".round-note");
    if (name) name.textContent = value.name;
    if (number) number.textContent = String(Math.round(value.percent));
    if (note) {
      note.textContent = value.note;
      note.hidden = value.note === "";
    }
  }
  const status = el("round-status");
  status.textContent = view.statusText;
  status.dataset["state"] = view.statusState;
}

/**
 * Show a status/error card.
 * @param card the message card
 */
function showMessage(card: Extract<UnraidCard, { kind: "message" }>): void {
  setRoundMessage(true);
  el("message-title").textContent = card.title;
  el("message-detail").textContent = card.detail;
  el("message").hidden = false;
  el("status").hidden = true;
}

fitToDisplay();
const notifyRendered = createRenderNotifier(400);

/** On a low upright page: hide the line at the foot of the storage panel when it would stick out of the panel. */
function fitFoot(): void {
  const foot = el("storage-foot");
  foot.hidden = false;
  const panel = foot.parentElement;
  if (!panel || !isLowUprightPage(window.innerWidth, window.innerHeight)) return;
  foot.hidden = panel.scrollHeight > panel.clientHeight;
}

/** Fit the storage panel and report the repaint. */
function fitAndNotify(): void {
  if (!el("status").hidden) {
    fitFoot();
    fitMore();
  }
  notifyRendered();
}

mountTickingCard<UnraidCard, Extract<UnraidCard, { kind: "message" }>, StatusView>({
  tickMs: TICK_MS,
  notify: fitAndNotify,
  isMessage: (card): card is Extract<UnraidCard, { kind: "message" }> => card.kind === "message",
  showMessage,
  buildView: buildStatusView,
  showView: showStatus,
});
