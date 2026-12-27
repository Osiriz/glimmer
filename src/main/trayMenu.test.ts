import { describe, expect, it, vi } from "vitest";
import { BuiltInModeSchema, screenModeTitle } from "../shared/settings";
import { buildModeMenuItems } from "./trayMenu";

describe("buildModeMenuItems", () => {
  it("returns nothing before the renderer reported", () => {
    expect(buildModeMenuItems([], "test", [], vi.fn())).toEqual([]);
  });

  it("builds one radio entry per usable mode and checks the active one", () => {
    const onSelect = vi.fn();
    const items = buildModeMenuItems(["test", "website", "openrouter"], "website", [], onSelect);
    expect(items.map((i) => [i.type, i.checked])).toEqual([
      ["radio", false],
      ["radio", true],
      ["radio", false],
      ["separator", undefined],
    ]);
    // Each entry is labelled (distinctly) and selects its own mode, in order.
    const radios = items.filter((i) => i.type === "radio");
    expect(new Set(radios.map((i) => i.label)).size).toBe(3);
    expect(radios.every((i) => typeof i.label === "string" && i.label !== "")).toBe(true);
    for (const radio of radios) (radio.click as () => void)();
    expect(onSelect.mock.calls.map(([mode]) => mode)).toEqual(["test", "website", "openrouter"]);
  });

  it("labels every content mode distinctly", () => {
    const labels = BuiltInModeSchema.options.map((mode) => screenModeTitle(mode, []));
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("lists an own card under its name, whose & does not mark a key", () => {
    const onSelect = vi.fn();
    const names = [{ mode: "customapi:main" as const, name: "Heat & Power" }];
    const [, own] = buildModeMenuItems(["clock", "customapi:main"], "customapi:main", names, onSelect);
    expect(own).toMatchObject({ label: "Heat && Power", checked: true });
    (own!.click as () => void)();
    expect(onSelect).toHaveBeenCalledWith("customapi:main");
  });

  it("passes the picked mode to the callback", () => {
    const onSelect = vi.fn();
    const [, gallery] = buildModeMenuItems(["test", "gallery"], "test", [], onSelect);
    (gallery!.click as () => void)();
    expect(onSelect).toHaveBeenCalledWith("gallery");
  });
});
