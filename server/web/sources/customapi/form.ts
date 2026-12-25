/**
 * The form of the Custom API: what is set up, the button that opens the editor, and the colours. Thin DOM code: the
 * rules are in `check.ts`, and the editor is the one of the Windows app (`src/sources/customapi/editor/`).
 */

import { t } from "../../../../src/shared/i18n/translate";
import { openCustomapiEditor } from "../../../../src/sources/customapi/editor/dialog";
import { SampleAnswerSchema } from "../../../../src/sources/customapi/sample";
import { setupSummary } from "../../../../src/sources/customapi/summary";
import { sendForm } from "../../formCheck";
import type { Context } from "../../ui/context";
import { button, byId, el } from "../../ui/dom";
import { failure, type FormKit, type SourceForm } from "../../ui/formKit";
import { checkCustomapi, editorSave } from "./check";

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
 */
function openEditor(ctx: Context): void {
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
      return answer.ok ? answer.value.startError : failure(answer.problem);
    },
    remove: async () => {
      const cleared = await ctx.api.call("customapi:clearSecret", []);
      const saved = cleared.ok ? await ctx.api.saveSettings({ customapiSetup: null }) : cleared;
      ctx.notify("customapi", saved.ok ? t("customapi.deleted") : "", false);
      await ctx.refresh();
      return saved.ok ? null : failure(saved.problem);
    },
    displaySize: () => ctx.state().display,
    mountPicture,
    onOpen: (open) => {
      clearInterval(timer);
      void ctx.api.setEditor(open);
      if (open) timer = setInterval(() => void ctx.api.setEditor(true), STILL_OPEN_MS);
    },
  });
}

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function customapiForm(kit: FormKit): SourceForm {
  const { customapiSetup } = kit.draft;
  const problem = el("p", { class: "form-status form-status-error", attrs: { role: "alert" } });
  kit.named("setup", {
    root: problem,
    setError: (text) => {
      problem.textContent = text ?? "";
    },
  });
  return {
    nodes: [
      el(
        "div",
        { class: "info-card" },
        el("p", { text: t("customapi.intro") }),
        el("p", { text: setupSummary(kit.hasSecret ? customapiSetup : null) }),
      ),
      button(t("customapi.open"), () => openEditor(kit.ctx), { class: "btn-primary btn-block" }),
      problem,
      kit.theme("customapiTheme"),
      ...kit.colors({
        follow: "customapiUseAppColors",
        primary: "customapiHue",
        secondary: "customapiHue2",
      }),
    ],
    check: () => checkCustomapi(kit.draft, kit.hasSecret),
  };
}
