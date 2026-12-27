/** What the gallery remembers: the images of the folder, what is shown and preloaded, and its settings. */

/** A gallery image, scaled once into a canvas of the display's frame size. It is only valid for that size and fit mode. */
export interface GalleryPicture {
  readonly canvas: HTMLCanvasElement;
  /** The fit mode it was scaled with (see {@link GalleryState.cover}). */
  readonly cover: boolean;
}

export interface GalleryState {
  files: string[];
  /** The shown image in `files`, -1 before the first one. */
  index: number;
  /** How long an image is shown (persisted). */
  durationMs: number;
  /** True fills the display and crops the image, false shows all of it with black bars (persisted). */
  cover: boolean;
  image: GalleryPicture | null;
  nextImage: GalleryPicture | null;
  nextIndex: number;
  /** When the images were last switched (performance.now() time, monotonic). */
  lastSwitchAt: number;
  loadFailedLogged: boolean;
}

export const galleryState: GalleryState = {
  files: [],
  index: -1,
  durationMs: 30_000,
  cover: false,
  image: null,
  nextImage: null,
  nextIndex: -1,
  lastSwitchAt: 0,
  loadFailedLogged: false,
};
