/**
 * The form of the Custom API: what is set up, the button that opens the editor, and the colours. Thin DOM code: the
 * rules are in `check.ts`, and the editor is the one of the Windows app (`src/sources/customapi/editor/`).
 */

import { t } from "../../../../src/shared/i18n/translate";
import { openCustomapiEditor } from "../../../../src/sources/customapi/editor/dialog";
import type { CustomapiSetup } from "../../../../src/sources/customapi/model";
import { SampleAnswerSchema } from "../../../../src/sources/customapi/sample";
import { setupSummary } from "../../../../src/sources/customapi/summary";
import { sendForm } from "../../formCheck";
import type { Context } from "../../ui/context";
import { button, byId, el } from "../../ui/dom";
import { failure, type FormKit, type SourceForm } from "../../ui/formKit";
import { checkCustomapi, editorSave } from "./check";

/** The id of the button that opens the editor. */
const OPEN_ID = "customapi-open";

/** The server is told this often that the editor is still open (it waits for a minute). */
const STILL_OPEN_MS = 20_000;

/**
 * Show the picture of the display: a copy of the one on the page.
 * @param place where it goes
 * @returns ends it
 */
function mountPicture(place: HTMLElement): () => void {
  const image = byId<HTMLImageElement>("preview");
  const canvas = el("canvas");
  place.append(canvas);
  const copy = (): void => {
    const { naturalWidth, naturalHeight } = image;
    if (naturalWidth === 0) return;
    canvas.width = naturalWidth;
    canvas.height = naturalHeight;
    canvas.getContext("2d")?.drawImage(image, 0, 0);
  };
  copy();
  image.addEventListener("load", copy);
  return () => image.removeEventListener("load", copy);
}

/**
 * Open the editor.
 * @param ctx the shared parts of the page
 * @param onChanged called when the setup was saved or deleted
 */
function openEditor(ctx: Context, onChanged: () => void): void {
  let timer: ReturnType<typeof setInterval> | undefined;
  openCustomapiEditor({
    // Others can open this page: the server never asks itself.
    allowLoopback: false,
    saved: () => ctx.state().settings.customapiSetup,
    hasConnection: () => ctx.state().secrets["customapi"]?.hasKey === true,
    loadSample: async (connection) => {
      const answer = await ctx.api.call("customapi:sample", [connection]);
      if (!answer.ok) return failure(answer.problem);
      const sample = SampleAnswerSchema.safeParse(answer.value);
      return sample.success ? sample.data : failure({ kind: "other" });
    },
    save: async (setup, connection) => {
      const answer = await sendForm(ctx.api, editorSave(setup, connection), "customapi");
      ctx.notify("customapi", "", false);
      await ctx.refresh();
      onChanged();
      return answer.ok
        ? { saved: true, problem: answer.value.startError }
        : { saved: false, problem: failure(answer.problem) };
    },
    remove: async () => {
      const cleared = await ctx.api.call("customapi:clearSecret", []);
      const saved = cleared.ok ? await ctx.api.saveSettings({ customapiSetup: null }) : cleared;
      ctx.notify("customapi", saved.ok ? t("customapi.deleted") : "", false);
      await ctx.refresh();
      onChanged();
      return saved.ok ? null : failure(saved.problem);
    },
    displaySize: () => ctx.state().display,
    mountPicture,
    onOpen: () => {
      void ctx.api.setEditor(true);
      timer = setInterval(() => void ctx.api.setEditor(true), STILL_OPEN_MS);
    },
    onClose: () => {
      clearInterval(timer);
      void ctx.api.setEditor(false);
      // Saving can build the form anew: then the button that had the focus before is gone.
      if (document.activeElement === document.body) document.getElementById(OPEN_ID)?.focus();
    },
  });
}

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function customapiForm(kit: FormKit): SourceForm {
  // The editor saves on its own, and a form with changed colours is not built anew: the setup is read each time.
  const setup = (): CustomapiSetup | null => kit.ctx.state().settings.customapiSetup;
  const summary = el("p");
  const showSummary = (): void => {
    summary.textContent = setupSummary(kit.hasSecret ? setup() : null);
  };
  showSummary();
  const open = button(t("customapi.open"), () => openEditor(kit.ctx, showSummary), {
    class: "btn-primary btn-block",
  });
  open.id = OPEN_ID;
  const problem = el("p", { class: "form-status form-status-error", attrs: { role: "alert" } });
  kit.named("setup", {
    root: problem,
    setError: (text) => {
      problem.textContent = text ?? "";
    },
  });
  return {
    nodes: [
      el("div", { class: "info-card" }, el("p", { text: t("customapi.intro") }), summary),
      open,
      problem,
      kit.theme("customapiTheme"),
      ...kit.colors({
        follow: "customapiUseAppColors",
        primary: "customapiHue",
        secondary: "customapiHue2",
      }),
    ],
    check: () => checkCustomapi(kit.draft, kit.hasSecret ? setup() : null),
  };
}
