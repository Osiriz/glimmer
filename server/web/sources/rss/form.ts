/** The form of RSS with its feed list (a feed is checked when it is added). Thin DOM code: the rules are in `check.ts`. */

import { t } from "../../../../src/shared/i18n/translate";
import { feedLabel, RssCheckSchema } from "../../../../src/sources/rss/model";
import { textInput } from "../../../../src/sourcekit/form/controls";
import { button, el } from "../../../../src/sourcekit/form/dom";
import { failure, type FormKit, onEnter, type SourceForm, statusLine } from "../../ui/formKit";
import { checkFeedAddress, checkRss, rssRejectText } from "./check";

/**
 * The feed list of the RSS source.
 * @param kit what the form is built with
 * @returns the node
 */
function feedList(kit: FormKit): HTMLElement {
  const status = statusLine();
  const list = el("ul", { class: "feed-list", attrs: { "aria-label": t("rss.feedList") } });
  const draw = (): void => {
    list.replaceChildren();
    for (const url of kit.draft.rssFeeds) {
      const name = feedLabel(url);
      list.append(
        el(
          "li",
          { class: "feed-item" },
          el("span", { class: "feed-name", text: name }),
          button(
            "×",
            () => {
              kit.set(
                "rssFeeds",
                kit.draft.rssFeeds.filter((feed) => feed !== url),
              );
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
    maxLength: 2048,
    placeholder: "https://example.org/feed.xml",
    info: { label: "rss.feedInfoLabel", texts: ["rss.feedInfo1", "rss.feedInfo2"] },
    onInput: () => {
      input.setError(null);
      kit.touched();
    },
  });
  let checking = false;
  const add = async (): Promise<void> => {
    // Enter can arrive while a check is running.
    if (checking) return;
    const typed = input.input.value;
    const checked = checkFeedAddress(kit.draft.rssFeeds, typed);
    if (!checked.ok) return status.say(t(checked.say.key, checked.say.params));
    status.say(t("rss.checking"));
    checking = true;
    const answer = await kit.ctx.api.call("rss:check", [checked.url]);
    checking = false;
    if (!answer.ok) return status.say(failure(answer.problem));
    const check = RssCheckSchema.safeParse(answer.value);
    if (!check.success) return status.say(t("web.error.refused"));
    if (!check.data.ok) return status.say(t(rssRejectText(check.data.reason)));
    kit.set("rssFeeds", [...kit.draft.rssFeeds, checked.url]);
    // Another address may have been typed during the check.
    if (input.input.value === typed) input.input.value = "";
    status.say(check.data.entries === 0 ? t("rss.addedEmpty") : "");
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
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function rssForm(kit: FormKit): SourceForm {
  return {
    nodes: [
      feedList(kit),
      kit.choice("rssPageSeconds", "rss.pageChange", [
        { value: 30, text: t("rss.page30") },
        { value: 60, text: t("rss.page60") },
        { value: 100, text: t("rss.page100") },
      ]),
      kit.theme("rssTheme"),
      ...kit.colors({ follow: "rssUseAppColors", primary: "rssHue", secondary: "rssHue2" }),
    ],
    check: () => checkRss(kit.draft),
  };
}
