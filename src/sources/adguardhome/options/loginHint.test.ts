import { expect, it, vi } from "vitest";

const { controls } = vi.hoisted(() => ({
  controls: { adguardhomeUrlInput: { value: "" }, adguardhomeLoginHint: { textContent: "" } },
}));

vi.mock("./elements", () => controls);

import { updateAdguardhomeLoginHint } from "./loginHint";

it("warns only for another PC over plain http", () => {
  for (const address of ["dns.example", "http://192.168.1.2:3000/login.html"]) {
    controls.adguardhomeUrlInput.value = address;
    updateAdguardhomeLoginHint();
    expect(controls.adguardhomeLoginHint.textContent).not.toBe("");
  }
  for (const address of ["", "https://dns.example", "http://127.0.0.1:3000"]) {
    controls.adguardhomeUrlInput.value = address;
    updateAdguardhomeLoginHint();
    expect(controls.adguardhomeLoginHint.textContent).toBe("");
  }
});
