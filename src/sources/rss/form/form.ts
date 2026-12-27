/**
 * The form of RSS with its feed list, for the app window and the page of the server. A feed is checked when it is added.
 * Thin DOM code: the rules are in `check.ts`.
 */

import { t, tn } from "../../../shared/i18n/translate";
import { onEnter, statusLine, textInput } from "../../../sourcekit/form/controls";
import { button, el } from "../../../sourcekit/form/dom";
import type { FormParts, SourceForm } from "../../../sourcekit/form/formParts";
import { feedLabel, RSS_PAGE_SECONDS, RSS_URL_MAX_LENGTH, RssCheckSchema } from "../model";
import { RSS_COLORS } from "../settings";
import { checkFeedAddress, checkRss, rssRejectText } from "./check";

/**
 * The feed list of the RSS source.
 * @param parts what the form is built with
 * @returns the node
 */
function feedList(parts: FormParts): HTMLElement {
  const status = statusLine();
  const list = el("ul", { class: "feed-list", attrs: { "aria-label": t("rss.feedList") } });
  const draw = (): void => {
    list.replaceChildren();
    for (const url of parts.draft.rssFeeds) {
      const name = feedLabel(url);
      list.append(
        el(
          "li",
          { class: "feed-item" },
          el("span", { class: "feed-name", text: name }),
          button(
            "×",
            () => {
              parts.set(
                "rssFeeds",
                parts.draft.rssFeeds.filter((feed) => feed !== url),
              );
              status.say("");
              draw();
            },
            { class: "badge-remove", attrs: { "aria-label": t("rss.remove", { name }) } },
          ),
        ),
      );
    }
  };
  draw();
  const input = textInput(t("rss.feedLabel"), {
    value: "",
    maxLength: RSS_URL_MAX_LENGTH,
    placeholder: "https://example.org/feed.xml",
    info: { label: "rss.feedInfoLabel", texts: ["rss.feedInfo1", "rss.feedInfo2"] },
    onInput: () => {
      input.setError(null);
      parts.touched();
    },
  });
  let checking = false;
  const add = async (): Promise<void> => {
    // Enter can arrive while a check is running.
    if (checking) return;
    const typed = input.input.value;
    const checked = checkFeedAddress(parts.draft.rssFeeds, typed);
    if (!checked.ok) return status.say(t(checked.say.key, checked.say.params));
    status.say(t("rss.checking"));
    checking = true;
    const answer = await parts.ask("rss:check", [checked.url], RssCheckSchema);
    checking = false;
    if (!answer.ok) return status.say(answer.text);
    const check = answer.value;
    if (!check.ok) return status.say(t(rssRejectText(check.reason)));
    parts.set("rssFeeds", [...parts.draft.rssFeeds, checked.url]);
    // Another address may have been typed during the check.
    if (input.input.value === typed) input.input.value = "";
    status.say(check.entries === 0 ? t("rss.addedEmpty") : tn("rss.added", check.entries));
    draw();
  };
  onEnter(input.input, () => void add());
  const addButton = button(t("common.add"), () => void add(), { class: "btn-secondary btn-block" });
  return el(
    "div",
    { class: "form-row form-row--stack" },
    el("div", { class: "form-row" }, input.root, addButton),
    list,
    status.root,
  );
}

/**
 * Build the form.
 * @param parts what it is built with
 * @returns the fields and their check
 */
export function rssForm(parts: FormParts): SourceForm {
  return {
    nodes: [
      feedList(parts),
      parts.theme("rssTheme"),
      ...parts.colors(RSS_COLORS),
      parts.choice(
        "rssPageSeconds",
        "rss.pageChange",
        RSS_PAGE_SECONDS.map((value) => ({ value, text: t(`rss.page${value}`) })),
      ),
    ],
    check: () => checkRss(parts.draft),
  };
}
