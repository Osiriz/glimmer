// pngjs ships no type declarations. These are the two calls the server uses
// (README of pngjs 7, "Sync API"); declared here instead of adding @types/pngjs as another dependency.
declare module "pngjs" {
  /** A decoded image: 8-bit RGBA, four bytes per pixel, rows top to bottom. */
  export interface PngImage {
    readonly width: number;
    readonly height: number;
    readonly data: Buffer;
  }

  /** What `PNG.sync.write` encodes. */
  export interface PngSource {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8Array | Uint8ClampedArray;
  }

  export const PNG: {
    readonly sync: {
      /** Decode a PNG file; the result is RGBA whatever the colour type of the file. */
      read(buffer: Buffer): PngImage;
      /** Encode RGBA pixels; `colorType` 2 drops the alpha channel. */
      write(png: PngSource, options?: { colorType?: 0 | 2 | 4 | 6 }): Buffer;
    };
  };
}
