/**
 * Renders the OpenRouter usage card into the static template page.
 *
 * The page receives a validated card from the main process and writes every value with
 * textContent / attributes / style properties — never as HTML. Nothing on the card depends on the
 * time of day (the month and the days are in the card), so the page only renders what it is sent;
 * the main process captures it only when its content actually changed.
 */

import { PLACEHOLDER } from "../../../sourcekit/format";
import { buildRoundUsageView, buildUsageView } from "../view";
import type { ModelView, UsageView } from "../view";
import { drawStrokes } from "../../../sourcekit/card/roundDraw";
import type { OpenrouterCard } from "../model";
import {
  createRenderNotifier,
  el,
  fitToDisplay,
  hideOverflowByHeight,
  mountTickingCard,
  setRoundMessage,
} from "../../../sourcekit/card/runtime";

/** The page has no clock of its own; this only keeps the shared skeleton's timer from running often. */
const TICK_MS = 600_000;

/**
 * Write the bars of the seven-day chart and their labels.
 * @param view the view model
 */
function showChart(view: UsageView): void {
  el("chart-peak").textContent = view.peakText;
  // The peak is only named when something was spent.
  el("bars").toggleAttribute("data-empty", view.peakText === "");
  for (const [index, bar] of view.bars.entries()) {
    const element = el(`bar-${index}`);
    element.style.height = `${bar.heightPercent}%`;
    element.dataset["kind"] = bar.kind;
    element.dataset["cost"] = bar.costText;
    const label = el(`bar-label-${index}`);
    label.textContent = bar.label;
    label.toggleAttribute("data-today", bar.isToday);
  }
}

/**
 * Fill the list of models.
 * @param models the rows (none shows a placeholder row)
 */
function showModels(models: readonly ModelView[]): void {
  if (models.length === 0) {
    const empty = document.createElement("li");
    empty.className = "row";
    empty.dataset["empty"] = "";
    empty.textContent = PLACEHOLDER;
    el("models-list").replaceChildren(empty);
    return;
  }
  el("models-list").replaceChildren(
    ...models.map((model, rank) => {
      const item = document.createElement("li");
      item.className = "row";
      item.dataset["rank"] = String(rank);
      const main = document.createElement("div");
      main.className = "row-main";
      const dot = document.createElement("span");
      dot.className = "row-dot";
      const name = document.createElement("span");
      name.className = "row-name";
      name.textContent = model.name;
      main.append(dot, name);
      const figures = document.createElement("div");
      figures.className = "row-figures mono";
      const tokens = document.createElement("span");
      tokens.className = "row-tokens";
      tokens.textContent = model.tokensText;
      const cost = document.createElement("span");
      cost.className = "row-cost";
      cost.textContent = model.costText;
      figures.append(tokens, cost);
      item.append(main, figures);
      return item;
    }),
  );
}

/**
 * Write the round usage view.
 * @param view the usage view model
 */
function showRoundUsage(view: UsageView): void {
  const round = buildRoundUsageView(view);
  drawStrokes(el("round-arcs"), round.strokes);
  const bars = el("round-bars");
  round.bars.forEach((bar, index) => {
    const rect = bars.querySelector<SVGRectElement>(`#round-bar-${index}`);
    if (!rect) throw new Error("Round bar element is missing.");
    rect.setAttribute("x", String(bar.x));
    rect.setAttribute("y", String(bar.y));
    rect.setAttribute("height", String(bar.height));
    rect.style.fill = bar.color;
  });
  const percent = el("round-percent");
  percent.textContent = round.percentLine;
  percent.hidden = round.percentLine === "";
  percent.dataset["state"] = round.stale ? "stale" : round.overBudget ? "over" : "ok";
  const cost = el("round-cost");
  cost.textContent = round.costText;
  const costSize = Math.max(22, Math.min(84, 440 / (round.costText.length * 0.58)));
  cost.style.fontSize = `${costSize}px`;
  cost.style.lineHeight = `${Math.round(costSize * 1.1)}px`;
  cost.dataset["state"] = round.stale ? "stale" : round.overBudget ? "over" : "ok";
  el("round-status").hidden = !round.stale;
  el("round-status").textContent = round.stale ? "STALE" : "";
  el("round-tokens").textContent = round.tokensText;
  const balance = el("round-balance");
  balance.textContent = round.balanceText;
  balance.hidden = !round.balanceVisible;
  balance.dataset["state"] = round.stale ? "stale" : round.overBudget ? "over" : "ok";
}

/**
 * Write the whole usage card.
 * @param view the view model
 */
function showUsage(view: UsageView): void {
  setRoundMessage(false);
  el("message").hidden = true;
  el("usage").hidden = false;
  showRoundUsage(view);

  el("badge").dataset["state"] = view.stale ? "stale" : "ok";
  el("badge-text").textContent = view.stale ? "Stale" : "API";
  el("month").textContent = view.monthText;
  el("year").textContent = view.yearText;
  el("requests-head").textContent = view.requestsText;
  el("requests-tile").textContent = view.requestsText;

  el("cost-value").textContent = view.costText;
  el("cost-value").dataset["long"] = String(view.costText.length > 6);
  el("cost-percent").textContent = view.percentText;
  el("cost-bar").style.width = `${view.barPercent}%`;
  // Without a budget the bar has nothing to measure: its space stays, its track is not drawn.
  el("cost-track").toggleAttribute("data-hidden", !view.hasBudget);
  el("cost-today").textContent = view.todayText;
  el("cost-budget").textContent = view.budgetShortText;

  el("tokens-value").textContent = view.tokensText;
  el("tokens-in-bar").style.width = `${view.inPercent}%`;
  el("tokens-out-bar").style.width = `${view.outPercent}%`;
  el("tokens-in").textContent = view.tokensInText;
  el("tokens-out").textContent = view.tokensOutText;

  showChart(view);
  showModels(view.models);
  el("foot-balance").textContent = view.balanceText;
  el("foot-budget").textContent = view.budgetText;
  // Last: the foot line takes room from the list.
  hideOverflowByHeight(el("models-list"));
}

/**
 * Show a status/error card.
 * @param card the message card
 */
function showMessage(card: Extract<OpenrouterCard, { kind: "message" }>): void {
  setRoundMessage(true);
  el("message-title").textContent = card.title;
  el("message-detail").textContent = card.detail;
  el("message").hidden = false;
  el("usage").hidden = true;
}

fitToDisplay();
const notifyRendered = createRenderNotifier(400);

mountTickingCard<OpenrouterCard, Extract<OpenrouterCard, { kind: "message" }>, UsageView>({
  tickMs: TICK_MS,
  notify: notifyRendered,
  isMessage: (card): card is Extract<OpenrouterCard, { kind: "message" }> => card.kind === "message",
  showMessage,
  buildView: (card) => buildUsageView(card),
  showView: showUsage,
});

// A resize re-lays out the page: fit the models again (mountTickingCard reports the repaint).
window.addEventListener("resize", () => {
  if (!el("usage").hidden) hideOverflowByHeight(el("models-list"));
});
