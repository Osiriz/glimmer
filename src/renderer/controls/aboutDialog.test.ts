import { describe, expect, it, vi } from "vitest";

const { fakes } = vi.hoisted(() => ({
  fakes: { dialog: { id: "dialog" }, open: { id: "open" }, close: { id: "close" } },
}));

vi.mock("../elements", () => ({
  aboutDialog: fakes.dialog,
  aboutOpenBtn: fakes.open,
  aboutCloseBtn: fakes.close,
}));
vi.mock("./modalDialog", () => ({ wireModalDialog: vi.fn() }));

import { wireAboutDialog } from "./aboutDialog";
import { wireModalDialog } from "./modalDialog";

describe("wireAboutDialog", () => {
  it("wires the info button, the dialog and its close button as a modal", () => {
    wireAboutDialog();
    expect(wireModalDialog).toHaveBeenCalledWith(fakes.dialog, fakes.open, fakes.close);
  });
});
