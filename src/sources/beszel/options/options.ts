/** What the app does with the Beszel form: the address, the login, the server and the look are sent to the main process, which polls. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { BeszelStatusSchema, normalizeBeszelUrl } from "../model";
import { BESZEL_COLORS } from "../settings";
import { beszelStart, beszelStyle } from "../start";
import { beszel } from "./bridge";
import { beszelCardForm } from "./form";

export const beszelActions = cardFormActions({
  mode: "beszel",
  label: "Beszel",
  form: beszelCardForm,
  bridge: beszel,
  secret: { store: beszel, status: BeszelStatusSchema, required: true, removed: "common.loginDeleted" },
  look: {
    colors: BESZEL_COLORS,
    restyle: (colors, saved) => beszel.setStyle(...beszelStyle(saved, colors)),
  },
  apply: ({ beszelLayout, beszelHistory }) => {
    if (beszelLayout !== undefined) beszel.setLayout(beszelLayout);
    if (beszelHistory !== undefined) beszel.setHistory(beszelHistory);
  },
  content: { keys: ["beszelSystem"], empty: "beszel.pickSystemFirst" },
  start: (saved, colors) => {
    if (saved.beszelSystem === "" || normalizeBeszelUrl(saved.beszelUrl) === null) return null;
    return () => beszel.start(...beszelStart(saved, colors));
  },
});
