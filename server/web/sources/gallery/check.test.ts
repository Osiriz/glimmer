import { expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../../../src/shared/settings";
import { checkGallery } from "./check";

it("sends the folder without spaces around it and the settings of the controls", () => {
  const draft = { ...DEFAULT_SETTINGS, galleryDurationSec: 50, galleryCover: true };
  expect(checkGallery(draft, " /media/pictures ")).toEqual({
    ok: true,
    patch: { galleryFolder: "/media/pictures", galleryDurationSec: 50, galleryCover: true },
    secrets: [],
  });
});

it.each(["", "  ", "a\0b"])("refuses the folder %j", (folder) => {
  expect(checkGallery(DEFAULT_SETTINGS, folder)).toEqual({
    ok: false,
    errors: { galleryFolder: "gallery.readFailed" },
  });
});
