import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls } = vi.hoisted(() => ({
  controls: {
    unraidUrlInput: { value: "" },
    unraidLoginHint: { textContent: "" },
  },
}));

vi.mock("./elements", () => controls);

import { updateUnraidLoginHint } from "./loginHint";

beforeEach(() => {
  controls.unraidUrlInput.value = "";
  controls.unraidLoginHint.textContent = "";
});

describe("updateUnraidLoginHint", () => {
  it("warns only for another PC over plain http", () => {
    for (const address of ["tower.local", "http://192.168.1.10:8080"]) {
      controls.unraidUrlInput.value = address;
      updateUnraidLoginHint();
      expect(controls.unraidLoginHint.textContent).not.toBe("");
    }
    for (const address of ["", "  ", "https://tower.local", "localhost", "http:/typo"]) {
      controls.unraidUrlInput.value = address;
      updateUnraidLoginHint();
      expect(controls.unraidLoginHint.textContent).toBe("");
    }
  });
});
