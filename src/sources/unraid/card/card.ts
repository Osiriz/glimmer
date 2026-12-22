/**
 * Renders the Unraid status card into the static template page.
 *
 * The page receives a validated card from the main process and writes every
 * value with textContent / style properties — never as HTML. The uptime is
 * counted from the boot time on a slow timer while the status card is shown;
 * the main process captures the page only when its text actually changed.
 */

import { buildStatusView } from "../view";
import type { BarView, PoolView, StatusView, TileView } from "../view";
import type { UnraidCard } from "../model";
import { createRenderNotifier, el, fitToDisplay, mountTickingCard } from "../../../sourcekit/card/runtime";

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
  el("avg-temp").textContent = view.storage.avgTempText;
  el("array-state").textContent = view.storage.arrayStateText;

  showTile("docker", view.docker);
  showTile("vms", view.vms);
  showTile("uptime", view.uptime);
}

/**
 * Show a status/error card.
 * @param card the message card
 */
function showMessage(card: Extract<UnraidCard, { kind: "message" }>): void {
  el("message-title").textContent = card.title;
  el("message-detail").textContent = card.detail;
  el("message").hidden = false;
  el("status").hidden = true;
}

fitToDisplay();
const notifyRendered = createRenderNotifier(400);

mountTickingCard<UnraidCard, Extract<UnraidCard, { kind: "message" }>, StatusView>({
  tickMs: TICK_MS,
  notify: notifyRendered,
  isMessage: (card): card is Extract<UnraidCard, { kind: "message" }> => card.kind === "message",
  showMessage,
  buildView: buildStatusView,
  showView: showStatus,
});
