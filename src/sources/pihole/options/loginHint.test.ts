import { expect, it, vi } from "vitest";

const { controls } = vi.hoisted(() => ({
  controls: { piholeUrlInput: { value: "" }, piholeLoginHint: { textContent: "" } },
}));

vi.mock("./elements", () => controls);

import { updatePiholeLoginHint } from "./loginHint";

it("warns only for another PC over plain http", () => {
  for (const address of ["pi.hole", "http://192.168.1.2/admin/"]) {
    controls.piholeUrlInput.value = address;
    updatePiholeLoginHint();
    expect(controls.piholeLoginHint.textContent).not.toBe("");
  }
  for (const address of ["", "https://pi.hole/admin/", "http://127.0.0.1"]) {
    controls.piholeUrlInput.value = address;
    updatePiholeLoginHint();
    expect(controls.piholeLoginHint.textContent).toBe("");
  }
});
